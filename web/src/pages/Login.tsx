import { useMutation, useQueryClient } from "@tanstack/react-query";
import { client, ok } from "../api";
import { Button, ErrorNote } from "../ui";

export function Login() {
  const cache = useQueryClient();
  const login = useMutation({
    mutationFn: (form: FormData) =>
      ok(client.POST("/api/login", { body: { email: String(form.get("email")), password: String(form.get("password")) } })),
    onSuccess: (me) => cache.setQueryData(["me"], me),
  });
  return (
    <main className="grid min-h-dvh place-items-center overflow-hidden bg-ink p-6">
      <div className="relative w-full max-w-sm">
        <div aria-hidden className="absolute inset-0 translate-x-6 translate-y-5 rotate-3 bg-pink shadow-paper" />
        <div aria-hidden className="absolute inset-0 translate-x-3 translate-y-2.5 rotate-[1.5deg] bg-canary shadow-paper" />
        <form action={(form) => login.mutate(form)} className="relative space-y-5 bg-white p-8 shadow-paper">
          <div className="border-b border-dashed border-muted pb-5">
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">Docket</h1>
            <p className="mt-1 text-muted">Read, check and compare invoices in any format.</p>
          </div>
          <label className="block space-y-1 font-medium">
            Email
            <input name="email" type="email" required autoComplete="username" autoFocus className="input font-normal" />
          </label>
          <label className="block space-y-1 font-medium">
            Password
            <input name="password" type="password" required autoComplete="current-password" className="input font-normal" />
          </label>
          <ErrorNote error={login.error} />
          <Button type="submit" look="primary" className="w-full" disabled={login.isPending}>
            {login.isPending ? "Signing in" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}
