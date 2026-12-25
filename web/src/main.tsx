import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileStack, GitCompareArrows, LogOut, ReceiptText } from "lucide-react";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Link, Route, Switch } from "wouter";
import { ApiError, client, ok, type Me } from "./api";
import "./index.css";
import { Compare } from "./pages/Compare";
import { Documents } from "./pages/Documents";
import { Invoices } from "./pages/Invoices";
import { Login } from "./pages/Login";
import { Workspace } from "./pages/Workspace";
import { ErrorNote, Loading } from "./ui";

const queries = new QueryClient({
  defaultOptions: {
    queries: { retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500) },
  },
});
queries.getQueryCache().subscribe(({ query }) => {
  const expired = query.state.error instanceof ApiError && query.state.error.status === 401;
  if (expired && query.queryKey[0] !== "me") queries.setQueryData(["me"], null);
});

const places = [
  { to: "/", name: "Documents", icon: FileStack },
  { to: "/invoices", name: "Invoices", icon: ReceiptText },
  { to: "/compare", name: "Compare", icon: GitCompareArrows },
];

function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const cache = useQueryClient();
  const leave = useMutation({ mutationFn: () => ok(client.POST("/api/logout")), onSuccess: () => (cache.clear(), location.assign("/")) });
  return (
    <>
      <a href="#main" className="sr-only z-20 bg-white p-3 focus:not-sr-only focus:absolute">
        Skip to content
      </a>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-[120rem] flex-wrap items-center gap-x-8 px-4 lg:px-6">
          <Link href="/" className="flex items-center gap-2 py-2 text-xl font-semibold tracking-tight">
            <img src="/icon.svg" alt="" className="size-8" />
            Docket
          </Link>
          <nav aria-label="Main" className="order-last flex w-full sm:order-none sm:w-auto">
            {places.map(({ to, name, icon: Icon }) => (
              <Link
                key={to}
                href={to}
                className={(active) =>
                  `flex min-h-12 flex-1 items-center justify-center gap-2 border-b-3 px-3 font-medium transition-colors sm:flex-none ${active ? "border-canary" : "border-transparent text-white/75 hover:text-white"}`
                }
              >
                <Icon size={18} aria-hidden />
                {name}
              </Link>
            ))}
          </nav>
          <p className="ml-auto hidden text-sm text-white/75 lg:block">
            Reading with <span className="font-mono">{me.extractor}</span>
          </p>
          <button
            type="button"
            onClick={() => leave.mutate()}
            className="ml-auto flex min-h-11 items-center gap-2 text-white/75 hover:text-white lg:ml-0"
          >
            <LogOut size={18} aria-hidden />
            Sign out
          </button>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[120rem] px-4 py-5 lg:px-6">
        {children}
      </main>
    </>
  );
}

function App() {
  const me = useQuery({
    queryKey: ["me"],
    staleTime: Infinity,
    queryFn: () =>
      ok(client.GET("/api/me")).catch((error: ApiError) => {
        if (error.status === 401) return null;
        throw error;
      }),
  });
  if (me.isPending) return <Loading />;
  if (me.error) return <ErrorNote error={me.error} />;
  if (!me.data) return <Login />;
  return (
    <Shell me={me.data}>
      <Switch>
        <Route path="/" component={Documents} />
        <Route path="/documents/:id">{({ id }) => <Workspace key={id} id={id} />}</Route>
        <Route path="/invoices" component={Invoices} />
        <Route path="/compare" component={Compare} />
        <Route>
          <h1 className="mb-2 text-2xl font-semibold">This page does not exist</h1>
          <Link href="/" className="text-link underline">
            Go to documents
          </Link>
        </Route>
      </Switch>
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
