import { toString } from "qrcode";
import { useEffect, useState } from "react";

/** The QR code holds exactly the invoice text. It is drawn in the browser. */
export function InvoiceQr({ invoice }: { invoice: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    toString(invoice, { type: "svg", margin: 2, errorCorrectionLevel: "L" }).then(
      (text) => active && setSvg(text),
      () => active && setSvg(null),
    );
    return () => {
      active = false;
    };
  }, [invoice]);
  return (
    <div className="size-40 shrink-0 rounded-md border border-line bg-surface">
      {svg && <img src={`data:image/svg+xml,${encodeURIComponent(svg)}`} alt="QR code of the Fiber invoice" className="size-full rounded-md" />}
    </div>
  );
}
