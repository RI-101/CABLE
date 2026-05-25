import Link from "next/link";

export default function UnauthorizedPage() {
  return (
    <main className="min-h-dvh flex items-center justify-center px-6">
      <div className="max-w-md w-full bg-surface border border-border rounded-lg p-8 text-center">
        <h1 className="text-2xl font-semibold mb-2">Access denied</h1>
        <p className="text-text-muted mb-6">
          Your account doesn&apos;t have permission to view this page.
          Contact the boss if you think this is a mistake.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-md bg-accent hover:bg-accent-hover px-4 py-2 text-sm font-medium transition"
        >
          Go home
        </Link>
      </div>
    </main>
  );
}
