export function slugifyFilename(value: string): string {
  const ascii = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return ascii || "dungeons";
}

export function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readJsonFile(
  file: File,
): Promise<{ ok: true; data: unknown } | { ok: false; errorEs: string }> {
  try {
    const text = await file.text();
    const parsed: unknown = JSON.parse(text);
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      errorEs: "El archivo no es un JSON válido.",
    };
  }
}
