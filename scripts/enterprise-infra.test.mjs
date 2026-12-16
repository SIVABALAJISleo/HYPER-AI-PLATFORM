import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import ts from "typescript";

const ROOT = process.cwd();

function toDataUrl(relPath, stubs = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), "utf8");
  let { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  for (const [specifier, replacement] of Object.entries(stubs)) {
    const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    outputText = outputText.replace(new RegExp(`(["'])${escaped}\\1`, "g"), `"${replacement}"`);
  }
  return `data:text/javascript,${encodeURIComponent(outputText)}`;
}

async function loadTsModule(relPath, stubs = {}) {
  return import(toDataUrl(relPath, stubs));
}

function derLen(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTlv(tag, val) {
  return Buffer.concat([Buffer.from([tag]), derLen(val.length), val]);
}
function derInt(buf) {
  const prefixed = buf[0] & 0x80 ? Buffer.concat([Buffer.from([0x00]), buf]) : buf;
  return derTlv(0x02, prefixed);
}
function createSelfSignedCertPem() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const sha256RsaAlgId = derTlv(0x30, Buffer.from("06092a864886f70d01010b0500", "hex"));
  const cnAttr = derTlv(0x31, derTlv(0x30, Buffer.concat([derTlv(0x06, Buffer.from("550403", "hex")), derTlv(0x0c, Buffer.from("hyper-idp"))])));
  const name = derTlv(0x30, cnAttr);
  const validity = derTlv(0x30, Buffer.concat([derTlv(0x17, Buffer.from("250101000000Z")), derTlv(0x17, Buffer.from("350101000000Z"))]));
  const tbs = derTlv(0x30, Buffer.concat([derTlv(0xa0, derInt(Buffer.from([2]))), derInt(Buffer.from([1])), sha256RsaAlgId, name, validity, name, publicKey]));
  const sig = crypto.createSign("sha256").update(tbs).sign(privateKey);
  const certDer = derTlv(0x30, Buffer.concat([tbs, sha256RsaAlgId, derTlv(0x03, Buffer.concat([Buffer.from([0]), sig]))]));
  const b64 = certDer.toString("base64").match(/.{1,64}/g).join("\n");
  return {
    certPem: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----`,
    privateKeyPem: privateKey,
  };
}

const safeUrlStub =
  "data:text/javascript," +
  encodeURIComponent(`
    export async function publicUrlRejectionReason(raw) {
      try {
        const u = new URL(raw);
        if (u.protocol !== "https:") return "HTTPS required";
        if (u.hostname === "127.0.0.1" || u.hostname === "localhost") return "Loopback blocked";
        return null;
      } catch {
        return "Invalid URL";
      }
    }
  `);

test("BYOC KMS envelope encryption, ARN/URI validation, tamper rejection, and secrets wrapping work cleanly", async () => {
  const kms = await loadTsModule("src/lib/enterprise-kms.ts", {
    "@/lib/safe-url": safeUrlStub,
  });

  const cipher = kms.encryptEnvelopeSecret("top-secret-db-token", "ws:demo:oidc");
  assert.ok(cipher.startsWith("v1:"));
  assert.equal(kms.decryptEnvelopeSecret(cipher, "ws:demo:oidc"), "top-secret-db-token");
  assert.equal(kms.decryptEnvelopeSecret(cipher, "ws:other:oidc"), null);

  assert.equal(kms.validateCloudNetworkProfile("aws-byoc", "bad-vpc").ok, false);
  assert.equal(kms.validateCloudNetworkProfile("aws-byoc", "vpc-0a1b2c3d4e5f67890").ok, true);

  assert.equal(kms.validateKmsDescriptor("aws-kms", "not-an-arn").ok, false);
  assert.equal(
    kms.validateKmsDescriptor(
      "aws-kms",
      "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012",
      "arn:aws:iam::123456789012:role/HyperRole"
    ).ok,
    true
  );
  assert.equal(kms.validateKmsDescriptor("azure-key-vault", "https://my-vault.vault.azure.net/keys/app-cmk").ok, true);

  const probe = kms.runKmsEnvelopeSelfTest({
    workspaceId: "ws-123",
    kmsProvider: "aws-kms",
    kmsKeyIdentifier: "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012",
  });
  assert.equal(probe.ok, true);
  assert.ok(probe.digest);

  const wrapped = kms.wrapProjectSecretsEnvelope({ STRIPE_KEY: "test_placeholder" }, "ws-123", "aws-kms", "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012");
  assert.equal(wrapped.algorithm, "AES-256-GCM");
  assert.ok(wrapped.ciphertext.startsWith("v1:"));
});

test("SIEM streamer formats OCSF 1.1 / ECS 8 payloads and blocks SSRF loopback endpoints", async () => {
  const vercelStub = "data:text/javascript," + encodeURIComponent("export const waitUntil = (p) => { void p; };");
  const drizzleStub = "data:text/javascript," + encodeURIComponent("export const and=()=>({}), eq=()=>({}), or=()=>({});");
  const dbStub = "data:text/javascript," + encodeURIComponent("export const getDb=()=>{}; export const isDatabaseConfigured=()=>false;");
  const emptyMod = "data:text/javascript," + encodeURIComponent("export const ensureEnterpriseSchema=async()=>{}; export const siemStreams={};");
  const kmsUrl = toDataUrl("src/lib/enterprise-kms.ts", { "@/lib/safe-url": safeUrlStub });

  const siem = await loadTsModule("src/lib/siem-streamer.ts", {
    "drizzle-orm": drizzleStub,
    "@vercel/functions": vercelStub,
    "@/db": dbStub,
    "@/db/ensure-enterprise": emptyMod,
    "@/db/schema": emptyMod,
    "@/lib/enterprise-kms": kmsUrl,
    "@/lib/safe-url": safeUrlStub,
  });

  const ocsf = siem.formatSiemEvent({ action: "org.policy_approval_granted", actorUserId: "u1", resourceId: "org1" }, "ocsf-1.1");
  assert.equal(ocsf.class_uid, 6003);
  assert.equal(ocsf.activity_name, "org.policy_approval_granted");

  const ecs = siem.formatSiemEvent({ action: "org.public_publish_blocked", actorUserId: "u1" }, "ecs-8");
  assert.equal(ecs.ecs.version, "8.11.0");
  assert.equal(ecs.event.outcome, "failure");

  const blocked = await siem.deliverBatchToSiemStream(
    {
      id: "s1",
      destination: "aws-s3",
      endpointUrl: "https://127.0.0.1/collect",
      authHeaderEnc: null,
      signingSecretEnc: null,
      format: "ocsf-1.1",
    },
    [{ action: "user.signin" }]
  );
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /SSRF guard blocked/);
});

test("SAML 2.0 XMLDSig RSA-SHA256 verification and OIDC PKCE challenge validate cryptographically", async () => {
  const { certPem, privateKeyPem } = createSelfSignedCertPem();
  new crypto.X509Certificate(certPem);

  const emptyStub = "data:text/javascript," + encodeURIComponent(`
    export const and=()=>({}), eq=()=>({}), inArray=()=>({});
    export const makeSignature=async()=>"sig";
    export const NextResponse={ json:(b)=>b, redirect:(u)=>u };
    export const getDb=()=>({});
    export const scimGroupRoleMappings={}; export const session={}; export const user={}; export const workspaceMembers={};
    export const recordAuditLog=async()=>{};
    export const getAuth=()=>({});
    export const grantInitialFreeCredits=async()=>{};
  `);
  const sso = await loadTsModule("src/lib/sso-session.ts", {
    "drizzle-orm": emptyStub,
    "better-auth/crypto": emptyStub,
    "next/server": emptyStub,
    "@/db": emptyStub,
    "@/db/schema": emptyStub,
    "@/lib/audit": emptyStub,
    "@/lib/auth": emptyStub,
    "@/lib/credits": emptyStub,
  });

  // PKCE S256 check
  assert.equal(
    sso.computePkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
  );

  // State cookie sign & tamper rejection
  const stateCookie = sso.signSsoStateCookie({
    workspaceId: "ws-1",
    protocol: "oidc",
    requestId: "_req123",
    domain: "acme.com",
    codeVerifier: "verifier",
    exp: Date.now() + 60_000,
  });
  assert.equal(sso.verifySsoStateCookie(stateCookie)?.workspaceId, "ws-1");
  assert.equal(sso.verifySsoStateCookie(`${stateCookie}tampered`), null);

  // Build signed SAML 2.0 Response XML
  const signedInfo = `<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/><ds:Reference URI="#_a1"><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><ds:DigestValue>abc=</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
  const sigB64 = crypto.createSign("RSA-SHA256").update(signedInfo, "utf8").sign(privateKeyPem).toString("base64");
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 300_000).toISOString();
  const samlXml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" InResponseTo="_req1"><saml:Issuer>https://idp.acme.com</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="_a1"><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${signedInfo}<ds:SignatureValue>${sigB64}</ds:SignatureValue></ds:Signature><saml:Subject><saml:NameID>alice@acme.com</saml:NameID></saml:Subject><saml:Conditions NotBefore="${nowIso}" NotOnOrAfter="${futureIso}"/><saml:AttributeStatement><saml:Attribute Name="groups"><saml:AttributeValue>Hyper-Admins</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion></samlp:Response>`;

  const valid = sso.verifySamlXmlAssertion({
    samlResponseBase64: Buffer.from(samlXml, "utf8").toString("base64"),
    certificatePem: certPem,
    expectedIssuer: "https://idp.acme.com",
    expectedDomain: "acme.com",
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.email, "alice@acme.com");
  assert.equal(valid.signatureVerified, true);
  assert.deepEqual(valid.groups, ["Hyper-Admins"]);

  // Wrong domain rejected
  const wrongDom = sso.verifySamlXmlAssertion({
    samlResponseBase64: Buffer.from(samlXml, "utf8").toString("base64"),
    certificatePem: certPem,
    expectedDomain: "other.com",
  });
  assert.equal(wrongDom.ok, false);

  // Tampered signature rejected
  const badSigXml = samlXml.replace(sigB64, Buffer.from("forged").toString("base64"));
  const forged = sso.verifySamlXmlAssertion({
    samlResponseBase64: Buffer.from(badSigXml, "utf8").toString("base64"),
    certificatePem: certPem,
  });
  assert.equal(forged.ok, false);
});

test("Wiz SCA/SAST and Aikido AI dynamic evaluation generate SARIF 2.1.0 and SOC2/ISO27001 controls", async () => {
  const scannerUrl = toDataUrl("src/lib/security-scanner.ts");
  const vendors = await loadTsModule("src/lib/security-vendors.ts", {
    "@/lib/safe-url": safeUrlStub,
    "@/lib/security-scanner": scannerUrl,
  });

  const evalRes = vendors.runVendorSecurityEvaluation({
    vendor: "wiz",
    projectId: "demo-app",
    files: {
      "package.json": JSON.stringify({ dependencies: { axios: "0.21.0", lodash: "4.17.15" } }),
      "src/app/api/pay/route.ts": "export async function POST(req: Request) { return Response.json({ ssn: '123-45-6789' }); }",
    },
    secretNames: [],
    workspacePosture: {
      ssoEnabled: true,
      scimEnabled: true,
      internalPublishOnly: true,
      kmsKeyStatus: "verified",
      siemStreamsCount: 1,
      auditLogCount: 25,
    },
  });

  assert.ok(evalRes.vendorFindings.some((f) => f.scanner === "SCA" && f.packageOrFile.includes("axios")));
  assert.ok(evalRes.vendorFindings.some((f) => f.scanner === "SAST"));
  assert.equal(evalRes.complianceControls.filter((c) => c.status === "passing").length >= 4, true);
  assert.equal(evalRes.sarifSummary.version, "2.1.0");
});

test("December 2026 governance: reachability CVE triage, mid-build credit check-in, automation cap, selective publish, and large-file cleanup", async () => {
  const scannerUrl = toDataUrl("src/lib/security-scanner.ts");
  const vendors = await loadTsModule("src/lib/security-vendors.ts", {
    "@/lib/safe-url": safeUrlStub,
    "@/lib/security-scanner": scannerUrl,
  });
  const gov = await loadTsModule("src/lib/automation-governance.ts");

  const evalRes = vendors.runVendorSecurityEvaluation({
    vendor: "wiz",
    projectId: "reach-app",
    files: {
      "package.json": JSON.stringify({ dependencies: { axios: "0.21.0", lodash: "4.17.15" } }),
      "src/lib/client.ts": 'import axios from "axios"; export const api = axios.create();',
    },
    secretNames: [],
    workspacePosture: {
      ssoEnabled: true,
      scimEnabled: false,
      internalPublishOnly: false,
      kmsKeyStatus: "verified",
      siemStreamsCount: 0,
      auditLogCount: 5,
    },
  });
  const axiosFinding = evalRes.vendorFindings.find((f) => f.scanner === "SCA" && f.packageOrFile.includes("axios"));
  const lodashFinding = evalRes.vendorFindings.find((f) => f.scanner === "SCA" && f.packageOrFile.includes("lodash"));
  assert.equal(axiosFinding?.reachable, true);
  assert.equal(axiosFinding?.severity, "high");
  assert.equal(lodashFinding?.reachable, false);
  assert.equal(lodashFinding?.severity, "low");

  const pauseCheck = gov.evaluateMidBuildCreditCheckIn({ creditsRemaining: 1.5, estimatedStepCost: 1.0 });
  assert.equal(pauseCheck.pauseRequired, true);
  assert.equal(pauseCheck.checkpointAction, "confirm-or-topup");

  assert.equal(gov.checkMonthlyAutomationCap({ monthlyCap: 10, usedThisMonth: 9, nextRunCost: 2 }).allowed, false);
  assert.equal(gov.checkMonthlyAutomationCap({ monthlyCap: 10, usedThisMonth: 5, nextRunCost: 2 }).allowed, true);

  assert.equal(
    gov.filterSelectiveWorkspaceAccess({
      visibility: "org-selected",
      ownerWorkspaceId: "ws-1",
      allowedWorkspaceIds: ["ws-2"],
      viewerWorkspaceIds: ["ws-2"],
    }),
    true
  );
  assert.equal(
    gov.filterSelectiveWorkspaceAccess({
      visibility: "org-selected",
      ownerWorkspaceId: "ws-1",
      allowedWorkspaceIds: ["ws-2"],
      viewerWorkspaceIds: ["ws-3"],
    }),
    false
  );

  const large = gov.findOversizedProjectFiles({ "big.bin": "x".repeat(200), "ok.ts": "hi" }, 100, 150);
  assert.equal(large.length, 1);
  assert.equal(large[0].path, "big.bin");
  assert.equal(large[0].exceedsGitHubLimit, true);
});
