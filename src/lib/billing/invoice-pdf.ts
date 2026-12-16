import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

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

export async function generateGstInvoicePdfBytes(input: InvoiceInput): Promise<Uint8Array> {
  const subtotal = input.items.reduce((sum, item) => sum + item.amount, 0);
  const tax = Number(((subtotal * input.taxRatePercent) / 100).toFixed(2));
  const total = Number((subtotal + tax).toFixed(2));

  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = 740;
  const draw = (text: string, isBold = false, size = 10) => {
    page.drawText(text, { x: 50, y, size, font: isBold ? bold : font, color: rgb(0.1, 0.1, 0.1) });
    y -= size + 6;
  };

  draw("HYPER AI PLATFORM (HYPER TECHNOLOGIES)", true, 14);
  draw("Supplier: SIVABALAJI | sivabalajihyper2006@gmail.com | +91 8667214592");
  draw(`Invoice ID: ${input.invoiceId} | Date: ${input.issuedAt}`);
  draw(`Bill To: ${input.customerName} (${input.customerEmail})`);
  draw(`Payment Ref: ${input.paymentReference}`);
  y -= 8;
  for (const item of input.items) {
    draw(`${item.description} x${item.quantity} @ ${input.currency} ${item.unitPrice.toFixed(2)} = ${input.currency} ${item.amount.toFixed(2)}`);
  }
  y -= 8;
  draw(`Subtotal: ${input.currency} ${subtotal.toFixed(2)}`);
  draw(`Tax (${input.taxRatePercent}%): ${input.currency} ${tax.toFixed(2)}`);
  draw(`Total: ${input.currency} ${total.toFixed(2)}`, true, 12);

  return await doc.save();
}
