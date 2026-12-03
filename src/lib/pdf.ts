/**
 * Prints an HTML document via a hidden iframe. In the print dialog choose "Save as PDF"
 * (Chrome: Destination > Save as PDF; Safari: PDF > Save as PDF). Works in Chrome and Safari on Mac and Windows.
 * The document <title> becomes the suggested file name.
 */
export function printHtml(html: string): void {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const go = () => {
    const win = frame.contentWindow!;
    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    (fonts ? fonts.ready : Promise.resolve()).then(() => {
      win.focus();
      win.print();
      setTimeout(() => frame.remove(), 60_000);
    });
  };
  if (doc.readyState === "complete") setTimeout(go, 300);
  else frame.onload = () => setTimeout(go, 300);
}
