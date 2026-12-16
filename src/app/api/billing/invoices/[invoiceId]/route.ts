import { NextRequest, NextResponse } from "next/server";
import { generateGstInvoicePdfBytes } from "@/lib/billing/invoice-pdf";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ invoiceId: string }> }
) {
  const { invoiceId } = await context.params;
  const pdfBytes = await generateGstInvoicePdfBytes({
    invoiceId,
    issuedAt: new Date().toISOString().slice(0, 10),
    customerName: "HYPER Workspace Customer",
    customerEmail: "billing@hyper-ai-platform.vercel.app",
    currency: "INR",
    taxRatePercent: 18,
    paymentReference: `cf_${invoiceId}`,
    items: [
      {
        description: "HYPER AI PLATFORM Credits",
        quantity: 1,
        unitPrice: 499,
        amount: 499,
      },
    ],
  });

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="hyper-invoice-${invoiceId}.pdf"`,
    },
  });
}
