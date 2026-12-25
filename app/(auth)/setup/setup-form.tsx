"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function SetupForm() {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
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
  useEffect(() => { heading.current?.focus(); }, [code]);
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

  return <>
    <h1 ref={heading} tabIndex={-1} className="auth-title">
      {code ? "Create your HR administrator account" : "Set up Neander Employee Directory & Leave"}
    </h1>
    <p className="auth-description">
      {code ? "Enter the email that received the link and choose a password." : "Use the email address you published with in Neander."}
    </p>
    <form onSubmit={submit} className="auth-form">
      <div className="auth-field">
        <Label htmlFor="publisher-email">Email</Label>
        <Input id="publisher-email" name="email" type="email" autoComplete="email" maxLength={254} required className="auth-input" />
      </div>
      {code && <>
        <div className="auth-field">
          <Label htmlFor="publisher-name">Your name</Label>
          <Input id="publisher-name" name="name" autoComplete="name" maxLength={120} required className="auth-input" />
        </div>
        <div className="auth-field">
          <Label htmlFor="publisher-password">Password</Label>
          <Input id="publisher-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required className="auth-input" />
        </div>
      </>}
      {message && <p ref={feedback} tabIndex={-1} role={message.error ? "alert" : "status"}
        className={message.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{message.text}</p>}
      <Button type="submit" disabled={pending} className="auth-submit">
        {pending ? "Working…" : code ? "Create account" : "Send sign-in link"}
      </Button>
    </form>
    <div className="auth-alt">
      {code && <Button type="button" variant="secondary" onClick={() => { setCode(""); setMessage(null); }}>
        Request a new sign-in link
      </Button>}
      <Button asChild variant={code ? "ghost" : "secondary"}><Link href="/sign-in#sign-in">Back to sign in</Link></Button>
    </div>
  </>;
}
