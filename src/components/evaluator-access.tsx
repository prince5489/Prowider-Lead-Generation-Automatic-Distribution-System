"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function EvaluatorAccess({ signedIn = false }: { signedIn?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className={signedIn ? "mb-3 text-right" : "mx-auto max-w-sm space-y-4 rounded-xl border bg-white p-6"}
      onSubmit={async (event) => {
        event.preventDefault();
        const password = new FormData(event.currentTarget).get("password");
        setBusy(true);
        setError("");
        try {
          const response = await fetch(signedIn ? "/api/test-tools/logout" : "/api/test-tools/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password }),
          });
          if (response.ok) return window.location.reload();
          setError((await response.json()).error.message);
        } catch {
          setError("Unable to reach the server. Please try again.");
        }
        setBusy(false);
      }}
    >
      {!signedIn && <>
        <h1 className="text-xl font-bold">Evaluator sign in</h1>
        <label className="block">Evaluator password
          <input type="password" name="password" autoComplete="current-password" required
            className="mt-2 block w-full rounded-md border p-2" />
        </label>
      </>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button type="submit" disabled={busy}>{signedIn ? "Sign out" : "Sign in"}</Button>
    </form>
  );
}
