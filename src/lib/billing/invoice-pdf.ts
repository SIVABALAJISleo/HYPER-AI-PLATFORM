export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface InvoiceInput {
  invoiceId: string;
  issuedAt: string;
  customerName: string;
  customerEmail: string;
  currency: "INR" | "USD";
  taxRatePercent: number;
  paymentReference: string;
  items: InvoiceLineItem[];
}

export function generateGstInvoicePdfBytes(input: InvoiceInput): Uint8Array {
  const subtotal = input.items.reduce((sum, item) => sum + item.amount, 0);
  const tax = Number(((subtotal * input.taxRatePercent) / 100).toFixed(2));
  const total = Number((subtotal + tax).toFixed(2));

  const lines = [
    "HYPER AI PLATFORM (HYPER TECHNOLOGIES)",
    "Supplier: SIVABALAJI | Email: sivabalajihyper2006@gmail.com | Phone: +91 8667214592",
    `Invoice ID: ${input.invoiceId} | Date: ${input.issuedAt}`,
    `Bill To: ${input.customerName} (${input.customerEmail})`,
    `Payment Ref: ${input.paymentReference}`,
    "------------------------------------------------------------",
    ...input.items.map(
      (i) => `${i.description} x${i.quantity} @ ${input.currency} ${i.unitPrice.toFixed(2)} = ${input.currency} ${i.amount.toFixed(2)}`
    ),
    "------------------------------------------------------------",
    `Subtotal: ${input.currency} ${subtotal.toFixed(2)}`,
    `Tax (${input.taxRatePercent}%): ${input.currency} ${tax.toFixed(2)}`,
    `Total: ${input.currency} ${total.toFixed(2)}`,
  ];

  const streamContent = `BT\n/F1 10 Tf\n50 750 Td\n14 TL\n${lines
    .map((l) => `(${l.replace(/[()\\]/g, "")}) Tj T*`)
    .join("\n")}\nET`;

  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${streamContent.length} >> stream
${streamContent}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000350 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
420
%%EOF`;

  return new TextEncoder().encode(pdf);
}
