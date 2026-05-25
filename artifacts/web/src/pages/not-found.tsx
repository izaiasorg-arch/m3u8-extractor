import { Link } from "wouter";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen gap-4 text-muted-foreground px-4">
      <p className="text-5xl font-black text-primary/20">404</p>
      <p className="text-sm">Page not found.</p>
      <Link href="/">
        <span className="text-xs text-primary hover:underline cursor-pointer">Back to home</span>
      </Link>
    </div>
  );
}
