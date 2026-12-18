import type { SupabaseClient } from "@supabase/supabase-js";
export function files(
  client: SupabaseClient | null,
  demo: boolean,
  chat: boolean,
  prefix: string,
  fail: (message: string) => void,
) {
  const bucket = client?.storage.from(chat ? "chat-files" : "course-files");
  async function upload(file: File) {
    const ext = (
      {
        "application/pdf": "pdf",
        "image/jpeg": "jpg",
        "image/png": "png",
      } as Record<string, string>
    )[file.type];
    if (!ext || file.size > 5242880)
      throw Error("Use a PDF, JPEG or PNG up to 5 MiB.");
    const id = crypto.randomUUID() + "." + ext;
    if (demo) {
      if (file.size > 1024 * 1024)
        throw Error("Demo files are limited to 1 MiB.");
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(Error("File unavailable"));
        r.readAsDataURL(file);
      });
      sessionStorage.setItem("file:" + id, data);
      return id;
    }
    const path = prefix + "/" + id;
    const { error } = await bucket!.upload(path, file);
    if (error) throw error;
    return path;
  }
  async function read(path: string) {
    let blob: Blob;
    if (demo) {
      const data = sessionStorage.getItem("file:" + path);
      if (!data) throw Error("Demo file expired");
      blob = await (await fetch(data)).blob();
    } else {
      const { data, error } = await bucket!.download(path);
      if (error) throw error;
      blob = data;
    }
    return blob;
  }
  async function download(path: string) {
    try {
      const blob = await read(path);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "attachment." + path.split(".").pop();
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return { upload, download, read };
}
