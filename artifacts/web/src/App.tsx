import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Switch, Link, useLocation } from "wouter";
import { Home as HomeIcon, Bookmark, History, Wrench, Tv2 } from "lucide-react";
import Home from "./pages/Home";
import ItemDetail from "./pages/ItemDetail";
import Favorites from "./pages/Favorites";
import HistoryPage from "./pages/History";
import Extractor from "./pages/Extractor";
import NotFound from "./pages/not-found";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60_000, retry: 1 },
  },
});

const NAV = [
  { href: "/", label: "Discover", icon: HomeIcon },
  { href: "/favorites", label: "Favorites", icon: Bookmark },
  { href: "/history", label: "History", icon: History },
  { href: "/extractor", label: "Extractor", icon: Wrench },
];

function NavItem({ href, label, icon: Icon }: { href: string; label: string; icon: React.ElementType }) {
  const [location] = useLocation();
  const active = href === "/" ? location === "/" : location.startsWith(href);
  return (
    <Link href={href}>
      <div
        data-testid={`nav-${label.toLowerCase()}`}
        className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg cursor-pointer transition-all active:scale-95 min-w-[44px] ${
          active
            ? "text-primary"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Icon size={20} strokeWidth={active ? 2.5 : 1.8} />
        <span className="text-[10px] font-medium">{label}</span>
        {active && <span className="w-1 h-1 rounded-full bg-primary absolute bottom-1" />}
      </div>
    </Link>
  );
}

function BottomNav() {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 md:hidden bg-card/90 backdrop-blur-xl border-t border-border">
      <div className="flex items-center justify-around px-2 py-1 safe-area-pb">
        {NAV.map((item) => <NavItem key={item.href} {...item} />)}
      </div>
    </nav>
  );
}

function Sidebar() {
  const [location] = useLocation();
  return (
    <aside className="hidden md:flex flex-col w-56 shrink-0 border-r border-border bg-card/50 min-h-screen sticky top-0 py-6">
      <div className="px-4 mb-8 flex items-center gap-2">
        <div className="w-7 h-7 rounded-md bg-primary flex items-center justify-center">
          <Tv2 size={16} className="text-primary-foreground" />
        </div>
        <span className="font-bold text-lg tracking-tight text-foreground">StreamVault</span>
      </div>
      <div className="flex flex-col gap-1 px-2">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? location === "/" : location.startsWith(href);
          return (
            <Link key={href} href={href}>
              <div
                data-testid={`sidebar-nav-${label.toLowerCase()}`}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-all ${
                  active
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                <Icon size={18} strokeWidth={active ? 2.5 : 1.8} />
                <span className="text-sm">{label}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </aside>
  );
}

export default function App() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex min-h-screen bg-background text-foreground">
        <Sidebar />
        <main className="flex-1 min-h-screen pb-20 md:pb-0 overflow-x-hidden">
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/item/:type/:id" component={ItemDetail} />
            <Route path="/favorites" component={Favorites} />
            <Route path="/history" component={HistoryPage} />
            <Route path="/extractor" component={Extractor} />
            <Route component={NotFound} />
          </Switch>
        </main>
        <BottomNav />
      </div>
    </QueryClientProvider>
  );
}
