import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { client, ok } from "../api";
import { Button, ErrorNote, Logo, Paper } from "../ui";

export function Login() {
  const cache = useQueryClient();
  const [shown, setShown] = useState(false);
  const login = useMutation({
    mutationFn: (form: FormData) =>
      ok(client.POST("/api/login", { body: { email: String(form.get("email")), password: String(form.get("password")) } })),
    onSuccess: (me) => cache.setQueryData(["me"], me),
  });
  useEffect(() => void (document.title = "Sign in | Docket"), []);
  return (
    <div className="grid min-h-dvh bg-white lg:grid-cols-2">
      <main className="flex flex-col px-6 py-4 sm:px-12">
        <Logo className="self-start" />
        <form action={(form) => login.mutate(form)} className="mx-auto my-auto w-full max-w-sm space-y-5 py-12">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
            <p className="mt-2 text-muted">Your documents and the invoices waiting for a look are inside.</p>
          </div>
          <label className="block space-y-1 font-medium">
            Email
            <input name="email" type="email" required autoComplete="username" autoFocus className="input font-normal" />
          </label>
          <div className="space-y-1">
            <label htmlFor="password" className="font-medium">
              Password
            </label>
            <div className="relative">
              <input id="password" name="password" type={shown ? "text" : "password"} required autoComplete="current-password" className="input pr-14" />
              <button
                type="button"
                aria-label={shown ? "Hide what was typed" : "Show what was typed"}
                onClick={() => setShown(!shown)}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-ink"
              >
                {shown ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              </button>
            </div>
          </div>
          <ErrorNote error={login.error} />
          <Button type="submit" look="primary" className="w-full lg:min-h-11" disabled={login.isPending}>
            {login.isPending ? "Signing in" : "Sign in"}
          </Button>
        </form>
      </main>
      <div aria-hidden className="lit hidden place-items-center overflow-hidden [--lamp:50%_45%] lg:grid">
        <Paper className="w-[78%] [--lean-x:16deg] [--lean-y:-20deg]">
          <img src="/sample-pdf.webp" alt="" className="relative w-full shadow-paper" />
        </Paper>
      </div>
    </div>
  );
}
