import { Suspense } from "react";
import { TopBar } from "@/components/TopBar";
import { LoginFlow } from "./LoginFlow";

export default function LoginPage() {
  return (
    <>
      <TopBar title="Sign in" meta="Pick your number and type your PIN." />
      <main className="page">
        <Suspense fallback={<p className="hint">Loading…</p>}>
          <LoginFlow />
        </Suspense>
      </main>
    </>
  );
}
