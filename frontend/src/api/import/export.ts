import { http } from "../client/http";

export function exportFileName(disposition: string | null) {
  const extended = /(?:^|;)\s*filename\*=UTF-8'[^']*'([^;]+)/i.exec(
    disposition ?? "",
  )?.[1];
  const normal = /(?:^|;)\s*filename=(?:"([^"]+)"|([^;]+))/i.exec(
    disposition ?? "",
  );
  let name = normal?.[1] ?? normal?.[2];
  try {
    if (extended) name = decodeURIComponent(extended.trim());
  } catch {
    // Use the ordinary filename if the extended parameter is malformed.
  }
  const clean = name
    ?.split(/[\\/]/)
    .at(-1)
    ?.replace(/[<>:"|?*\p{Cc}]/gu, "")
    .trim();
  return clean && /[^. ]\.csv$/i.test(clean) ? clean : "planning-poker.csv";
}

export async function fetchExport(token: string, id: string) {
  const result = await http.request(`/sessions/${id}/csv/export`, {
    token,
    download: true,
  });
  return { file: result.file, name: exportFileName(result.contentDisposition) };
}

export function downloadExport({
  file,
  name,
}: Awaited<ReturnType<typeof fetchExport>>) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}
