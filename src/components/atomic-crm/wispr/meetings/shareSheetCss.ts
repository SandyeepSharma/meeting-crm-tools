// Styles of the client notes sheet. Shared by the preview, the HTML download and the notes email renderer.
/** Styles of the notes themselves. Also inlined into the downloaded HTML file. */
export const SHEET_CSS = `
.cs-sheet{box-sizing:border-box;background:#fff;color:#1a1a1a;width:100%;max-width:210mm;margin:0 auto;padding:18mm 16mm;box-shadow:0 2px 14px rgba(0,0,0,.12);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;font-size:12pt;line-height:1.55}
.cs-sheet h1{font-size:21pt;line-height:1.25;margin:6px 0 8px;font-weight:700}
.cs-sheet h2{font-size:14pt;margin:26px 0 8px;padding-bottom:4px;border-bottom:1px solid #d8d8d8;font-weight:700;break-after:avoid}
.cs-sheet h3{font-size:12pt;margin:14px 0 4px;font-weight:600;break-after:avoid}
.cs-sheet p{margin:0 0 8px}
.cs-sheet ul{margin:0;padding-left:20px}
.cs-sheet li{margin:3px 0;break-inside:avoid}
.cs-from{font-size:11pt;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#555}
.cs-meta{font-size:11.5pt;color:#444}
.cs-due{color:#555;white-space:nowrap}
.cs-wait{color:#555;font-size:11pt;margin-top:24px}
.cs-link{text-decoration:underline;background:none;border:0;padding:0;font:inherit;color:#1a1a1a;cursor:pointer}
.cs-area{display:block;width:100%;box-sizing:border-box;margin:4px 0 8px;padding:6px 8px;border:1px solid #bbb;border-radius:6px;font:inherit;line-height:1.45;resize:vertical}
@media (max-width:600px){.cs-sheet{padding:20px 16px;font-size:15px}.cs-sheet h1{font-size:21px}.cs-sheet h2{font-size:17px}.cs-sheet h3{font-size:15px}}
@media print{@page{size:A4;margin:14mm 0}.cs-sheet{box-shadow:none;max-width:none;width:auto;padding:0 18mm;margin:0}}
`;
