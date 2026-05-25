import { redirect } from "next/navigation";
import { getSessionUser, roleHome } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in — ARKS" };

export default async function LoginPage({
  searchParams
}: {
  searchParams: { next?: string };
}) {
  const user = await getSessionUser();
  if (user) redirect(searchParams.next?.startsWith("/") ? searchParams.next : roleHome(user.role));

  return (
    <main className="min-h-dvh flex items-center justify-center px-6 bg-bg">
      <div className="w-full max-w-sm">
        {/* Wordmark */}
        <div className="mb-10 text-center">
          <div className="font-mono text-[11px] tracking-[0.2em] uppercase text-text-muted mb-3">
            ARKS · Cable Platform
          </div>
          <h1 className="text-4xl font-bold tracking-tight" style={{ letterSpacing: "-0.03em" }}>
            Sign in
          </h1>
          <p className="text-text-muted mt-2 text-sm">
            Automated Recharge &amp; Knowledge System
          </p>
        </div>

        {/* Card */}
        <div className="bg-surface border border-border rounded-lg p-6 shadow-sm">
          <LoginForm next={searchParams.next} />
        </div>

        <p className="text-[11px] text-text-muted text-center mt-5 tracking-wide">
          Authorized users only · All access is logged
        </p>
      </div>
    </main>
  );
}
