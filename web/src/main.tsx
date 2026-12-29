import { CSPProvider } from "@base-ui/react/csp-provider";
import { Menu } from "@base-ui/react/menu";
import { Tooltip } from "@base-ui/react/tooltip";
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileStack, GitCompareArrows, LogOut, ReceiptText, Users } from "lucide-react";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import { ApiError, client, ok, type Me } from "./api";
import "./index.css";
import { Compare } from "./pages/Compare";
import { Documents } from "./pages/Documents";
import { Invoices } from "./pages/Invoices";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { NotFound } from "./pages/NotFound";
import { People } from "./pages/People";
import { Workspace } from "./pages/Workspace";
import { Toaster } from "./popups";
import { ErrorNote, Loading, Logo } from "./ui";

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
  { to: "/documents", name: "Documents", icon: FileStack },
  { to: "/invoices", name: "Invoices", icon: ReceiptText },
  { to: "/compare", name: "Compare", icon: GitCompareArrows },
];

const entry = "mt-1 flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 outline-none data-highlighted:bg-desk lg:min-h-9";

/** Who is signed in, what reads the documents, and the way out. */
const Account = ({ me, leave }: { me: Me; leave: () => void }) => (
  <Menu.Root>
    <span className="ml-auto hidden text-sm text-white/75 lg:block">
      Reading with <span className="font-mono">{me.extractor}</span>
    </span>
    <Menu.Trigger
      aria-label={`Account of ${me.email}`}
      className="grid size-11 place-items-center rounded-full bg-canary bg-clip-content p-1 text-base font-semibold text-ink uppercase transition hover:brightness-105 data-popup-open:ring-3 data-popup-open:ring-white/30 max-lg:ml-auto lg:size-10 lg:p-0.5"
    >
      {me.email[0]}
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner sideOffset={8} align="end" className="z-30">
        <Menu.Popup className="pop w-64 p-1">
          <div className="border-b border-line px-3 py-2.5">
            <p className="truncate font-medium">{me.email}</p>
            <p className="text-sm text-muted">Reading with {me.extractor}</p>
          </div>
          {me.role === "admin" && (
            <Menu.LinkItem render={<Link href="/people" />} closeOnClick className={entry}>
              <Users size={16} aria-hidden />
              People
            </Menu.LinkItem>
          )}
          <Menu.Item onClick={leave} className={entry}>
            <LogOut size={16} aria-hidden />
            Sign out
          </Menu.Item>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
);

function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const cache = useQueryClient();
  const [path] = useLocation();
  const leave = useMutation({ mutationFn: () => ok(client.POST("/api/logout")), onSuccess: () => (cache.clear(), location.assign("/")) });
  return (
    <div className="flex h-dvh flex-col">
      <a href="#main" className="sr-only z-20 bg-white p-3 focus:not-sr-only focus:absolute">
        Skip to content
      </a>
      <header className="lit z-10 shrink-0 text-white shadow-panel [--lamp:0%_0%]">
        <div className="mx-auto flex max-w-[120rem] flex-wrap items-center gap-x-6 px-4 lg:px-6">
          <Logo to="/documents" />
          <nav aria-label="Main" className="order-last flex w-full gap-1 pb-2 sm:order-none sm:w-auto sm:pb-0">
            {places.map(({ to, name, icon: Icon }) => (
              <Link
                key={to}
                href={to}
                className={(active) =>
                  `flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-2 font-medium transition-colors sm:flex-none sm:px-3 lg:min-h-9 ${active ? "bg-white/15 inset-ring inset-ring-white/15 [&>svg]:text-canary" : "text-white/75 hover:bg-white/10 hover:text-white"}`
                }
              >
                <Icon size={18} aria-hidden />
                {name}
              </Link>
            ))}
          </nav>
          <Account me={me} leave={() => leave.mutate()} />
        </div>
      </header>
      <main key={path} id="main" className="scroller min-h-0 flex-1 pane:overflow-hidden">
        <div className="mx-auto flex max-w-[120rem] flex-col px-4 py-5 has-data-bleed:contents lg:px-6 pane:h-full">{children}</div>
      </main>
    </div>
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
  const admin = me.data?.role === "admin";
  const inside = (page: ReactNode) => (me.data ? <Shell me={me.data}>{page}</Shell> : <Login />);
  return (
    <Switch>
      <Route path="/">
        <Landing signedIn={!!me.data} />
      </Route>
      <Route path="/login">{me.data ? <Redirect to="/documents" replace /> : <Login />}</Route>
      <Route path="/documents">{inside(<Documents />)}</Route>
      <Route path="/documents/:id">{({ id }) => inside(<Workspace key={id} id={id} admin={admin} />)}</Route>
      <Route path="/invoices">{inside(<Invoices />)}</Route>
      <Route path="/compare">{inside(<Compare />)}</Route>
      <Route path="/people">{inside(admin ? <People me={me.data!} /> : <NotFound />)}</Route>
      <Route>
        {me.data ? (
          inside(<NotFound />)
        ) : (
          <main className="h-dvh overflow-auto">
            <NotFound visitor />
          </main>
        )}
      </Route>
    </Switch>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      {/* The content security policy refuses <style> elements, so Base UI must not write any. */}
      <CSPProvider disableStyleElements>
        <Tooltip.Provider delay={400}>
          <App />
        </Tooltip.Provider>
        <Toaster />
      </CSPProvider>
    </QueryClientProvider>
  </StrictMode>,
);
