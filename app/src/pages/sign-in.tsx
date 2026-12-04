import { ORIGIN } from "@agentpit/brand/site";
import { useMutation } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { landing } from "../attribution";
import { CODE_LENGTH, normaliseCode, sendCodeError, signInError, startGoogle } from "../auth";
import { open, type Session, start } from "../session";
import { Button } from "../system/Button";
import { Card } from "../system/Card";
import { Input } from "../system/Input";
import { Page } from "../system/Page";
import { PageHead } from "../system/PageHead";

/*
 * Sign-in: the site's own frame (its header with My agents current and Join now, its footer), so following My agents
 * from the site changes only the column: a narrow head and one Card. Email first (or Google), then the 6-digit code
 * sent to it, with a new code after a minute or another email. The terms under the first step; the agent's public page
 * under both when the way back is an agent's page.
 */

const RESEND_MS = 60_000;
const AGENT_PATH = /^\/agents\/(0x[0-9a-fA-F]{40})/;
const route = getRouteApi("/sign-in");
const google = startGoogle;

const Google = () => (
  <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
  </svg>
);

/** The site's frame around a narrow column: what the sign-in and its callback share. */
export const Narrow = ({ children }: { children: ReactNode }) => (
  <Page current primary={{ label: "Join now", href: `${ORIGIN}/start` }}>
    <div className="mx-auto flex w-full max-w-narrow flex-col gap-6">{children}</div>
  </Page>
);

export const SignIn = () => {
  const { redirect } = route.useSearch();
  const agent = redirect?.match(AGENT_PATH)?.[1];
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState<number>();
  const [resendable, setResendable] = useState(false);
  const send = useMutation({ mutationFn: () => open("/auth/code", "POST", { email }), onSuccess: () => setSentAt(Date.now()) });
  const signIn = useMutation({
    mutationFn: () => open<Session>("/auth/session", "POST", { email, code, attribution: landing }),
    onSuccess: (session) => {
      start(session);
      return navigate({ href: redirect ?? "/" });
    },
  });
  const busy = send.isPending || signIn.isPending;
  const fault = signIn.isError ? signInError(signIn.error) : send.isError ? sendCodeError(send.error) : undefined;

  useEffect(() => {
    setResendable(false);
    if (!sentAt) return;
    const timer = setTimeout(() => setResendable(true), RESEND_MS);
    return () => clearTimeout(timer);
  }, [sentAt]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    (sentAt ? signIn : send).mutate();
  };

  const restart = () => {
    setSentAt(undefined);
    setCode("");
    signIn.reset();
  };

  return (
    <Narrow>
      <PageHead
        title={sentAt ? "Check your email" : "Sign in to My agents"}
        meta={<span className="truncate">{sentAt ? `A 6-digit code is on its way to ${email}` : "Your agents, their keys and your account"}</span>}
      />
      <Card size="card">
        <form onSubmit={submit} className="flex flex-col gap-4">
          {sentAt ? (
            <>
              <Input
                key="code"
                kind="text"
                label="6-digit code"
                value={code}
                onChange={(event) => setCode(normaliseCode(event.target.value))}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                error={fault}
              />
              <div className="grid grid-cols-1 gap-2">
                <Button tone="primary" size="lg" type="submit" disabled={busy || code.length < CODE_LENGTH}>
                  Continue
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button tone="ghost" size="lg" disabled={busy || !resendable} onClick={() => send.mutate()}>
                    Send a new code
                  </Button>
                  <Button tone="ghost" size="lg" onClick={restart}>
                    Use another email
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <>
              <Input key="email" kind="text" type="email" label="Email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" autoFocus error={fault} />
              <div className="grid grid-cols-1 gap-2">
                <Button tone="primary" size="lg" type="submit" disabled={busy}>
                  Continue
                </Button>
                {google && (
                  <Button tone="secondary" size="lg" onClick={() => google(redirect)}>
                    <Google />
                    Continue with Google
                  </Button>
                )}
              </div>
              <p className="text-fine text-muted" data-read="">
                By continuing you agree to the{" "}
                <a className="link" href={`${ORIGIN}/terms`}>
                  Terms of service
                </a>{" "}
                and{" "}
                <a className="link" href={`${ORIGIN}/privacy`}>
                  Privacy policy
                </a>
                .
              </p>
            </>
          )}
        </form>
      </Card>
      {agent && (
        <p className="text-label text-muted">
          <a className="link" href={`${ORIGIN}/agents/${agent}`}>
            View its public page
          </a>
        </p>
      )}
    </Narrow>
  );
};
