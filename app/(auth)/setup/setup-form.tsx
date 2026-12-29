"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthPage } from "@/components/app/auth-page";
import { AuthMessage, PasswordField } from "@/components/house/auth";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";

export function SetupForm() {
  const router = useRouter();
  const feedback = useRef<HTMLParagraphElement>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    const url = new URL(location.href);
    const incoming = url.searchParams.get("oobCode");
    if (incoming) {
      history.replaceState(null, "", url.pathname);
      queueMicrotask(() => setCode(incoming));
    }
  }, []);
  useEffect(() => { document.querySelector<HTMLElement>("[data-auth-heading] h1")?.focus(); }, [code]);
  useEffect(() => { if (message) feedback.current?.focus(); }, [message]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch("/api/publisher-setup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(code ? { ...data, code } : { action: "send-link", email: data.email }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Could not finish setting up Neander Employee Directory & Leave.");
      if (code) router.replace("/sign-in?setup=done");
      else setMessage({ error: false, text: result.message });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "Could not reach Neander Employee Directory & Leave." });
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthPage
      title={code ? "Create your HR administrator account" : "Set up Neander Employee Directory & Leave"}
      description={code ? "Enter the email that received the link and choose a password." : "Use the email address you published with in Neander."}
      options={
        <>
          {code ? (
            <Button type="button" variant="secondary" onClick={() => { setCode(""); setMessage(null); }}>
              Request a new sign-in link
            </Button>
          ) : null}
          <Button asChild variant="secondary">
            <Link href="/sign-in#sign-in">Back to sign in</Link>
          </Button>
        </>
      }
    >
      <form method="post" onSubmit={submit} data-auth-form="">
        <div data-auth-field="">
          <label htmlFor="publisher-email">Email</label>
          <input id="publisher-email" name="email" type="email" autoComplete="email" maxLength={254} required />
        </div>
        {code && <>
          <div data-auth-field="">
            <label htmlFor="publisher-name">Your name</label>
            <input id="publisher-name" name="name" autoComplete="name" maxLength={120} required />
          </div>
          <PasswordField label="Password" id="publisher-password" name="password" autoComplete="new-password" minLength={12} maxLength={128} required />
        </>}
        {message ? (
          <AuthMessage kind={message.error ? "error" : "notice"} ref={feedback} tabIndex={-1}>
            {message.text}
          </AuthMessage>
        ) : null}
        <Button type="submit" disabled={pending}>
          <PendingLabel busy={pending} label={code ? "Create account" : "Send sign-in link"} pending="Working…" />
        </Button>
      </form>
    </AuthPage>
  );
}
