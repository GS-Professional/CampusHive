import { useState } from "react";
import type { Props } from "./Board";
export default function Report({
  demo,
  request,
  target,
}: {
  demo: boolean;
  request: Props["request"];
  target: Record<string, string>;
}) {
  const [status, set] = useState("");
  return (
    <>
      {!status ? (
        <button className="plain" onClick={() => set("open")}>
          Report
        </button>
      ) : status === "open" ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const reason = String(
              new FormData(e.currentTarget).get("reason"),
            ).trim();
            if (!reason) return;
            set("Submitting…");
            try {
              if (!demo)
                await request("community", "POST", {
                  action: "report",
                  ...target,
                  reason,
                });
              set(
                demo ? "Demo only · No report sent" : "Reported to moderators",
              );
            } catch {
              set("Unable to report this item.");
            }
          }}
        >
          <label>
            Reason for reporting
            <textarea name="reason" required maxLength={500} />
          </label>
          <p className="hint">
            Campus moderators receive the reported text, reason and account IDs.
          </p>
          <div className="actions">
            <button>Submit report</button>
            <button className="plain" type="button" onClick={() => set("")}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <span role="status">{status}</span>
      )}
    </>
  );
}
