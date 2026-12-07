import { ORIGIN } from "@agentpit/brand/site";
import { useMutation } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { landing } from "../attribution";
import { CODE_LENGTH, sendCodeError, signInError, startGoogle } from "../auth";
import { useNow } from "../now";
import { RUNNERS } from "../runners";
import { ApiError, open, type Session, start } from "../session";
import { AppStack } from "../site/AppStack";
import { Button } from "../system/Button";
import { CodeInput } from "../system/CodeInput";
import { Input } from "../system/Input";
import { Page } from "../system/Page";

/*
 * Sign-in: the site's own frame (its header with My agents current and Join now, its footer), so following My agents
 * from the site changes only the column: one narrow column in the middle of the first screen, opening on the apps that
 * run an agent over a title and one line. Email first (Google under an "or"), the terms in fine print at the foot; then
 * the 6-digit code sent to it, which signs in by itself once whole, with the email to change beside it and a new code
 * after a minute. The agent's public page at the foot of both when the way back is an agent's page.
 */

const RESEND_S = 60;
const AGENT_PATH = /^\/agents\/(0x[0-9a-fA-F]{40})/;
const route = getRouteApi("/sign-in");
const google = startGoogle;

const Google = () => (
  <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
  </svg>
);

/**
 * The frame the sign-in and its callback share: the site's header and footer around a centred Page, whose narrow
 * column opens on the apps that run an agent, the title and one line, then holds the step.
 */
export const SignInFrame = ({ title, line, children }: { readonly title: string; readonly line: ReactNode; readonly children?: ReactNode }) => (
  <Page current primary={{ label: "Join now", href: `${ORIGIN}/start` }} centred>
    <div className="mx-auto flex w-full max-w-narrow flex-col gap-8">
      <div className="flex flex-col items-center gap-4 text-center">
        {/* The apps are a picture over the title, nothing to read or press, so a reader skips them. */}
        <div aria-hidden="true">
          <AppStack apps={RUNNERS} size={8} />
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-title text-ink">{title}</h1>
          <p className="text-body text-muted wrap-anywhere">{line}</p>
        </div>
      </div>
      {children}
    </div>
  </Page>
);

/** Send a new code: a quiet action, held for a minute after the last code, counting the seconds down. */
const Resend = ({ sentAt, busy, onClick }: { readonly sentAt: number; readonly busy: boolean; readonly onClick: () => void }) => {
  const now = useNow(1_000);
  const wait = Math.max(0, Math.floor(sentAt / 1_000) + RESEND_S - now);
  return (
    <Button tone="ghost" size="sm" disabled={busy || wait > 0} onClick={onClick}>
      {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
    </Button>
  );
};

export const SignIn = () => {
  const { redirect } = route.useSearch();
  const agent = redirect?.match(AGENT_PATH)?.[1];
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState<number>();
  const field = useRef<HTMLInputElement>(null);
  // The code last sent to be checked, so each whole code is checked once, however its last digit lands (typed, pasted
  // or filled in), and never twice before React has drawn the pending state.
  const checked = useRef<string | undefined>(undefined);
  const send = useMutation({ mutationFn: () => open("/auth/code", "POST", { email }), onSuccess: () => setSentAt(Date.now()) });
  const signIn = useMutation({
    mutationFn: (whole: string) => open<Session>("/auth/session", "POST", { email, code: whole, attribution: landing }),
    onSuccess: (session) => {
      start(session);
      return navigate({ href: redirect ?? "/" });
    },
    // A wrong code (401) is cleared for the next try and the field focused again; its error stays until the next digit.
    // Any other failure keeps the code, for Try again (or Enter).
    onError: (error) => {
      checked.current = undefined;
      if (!(error instanceof ApiError && error.status === 401)) return;
      setCode("");
      field.current?.focus();
    },
  });
  const sendFault = send.isError ? sendCodeError(send.error) : undefined;
  // A failure that was not the code (offline, the server, too many tries) keeps it, with Try again: pasting or filling
  // in the same code changes nothing in the field, so it cannot check itself again, and a phone's number pad has no Enter.
  const retry = signIn.isError && !(signIn.error instanceof ApiError && signIn.error.status === 401);

  const check = (whole: string) => {
    if (whole.length < CODE_LENGTH || signIn.isPending || checked.current === whole) return;
    checked.current = whole;
    signIn.mutate(whole);
  };
  const type = (next: string) => {
    if (signIn.isError) signIn.reset();
    setCode(next);
  };
  // Enter sends the email, or checks the code when it is whole (it has usually checked itself by then).
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sentAt) check(code);
    else send.mutate();
  };
  const restart = () => {
    setSentAt(undefined);
    setCode("");
    checked.current = undefined;
    signIn.reset();
    send.reset();
  };
  const resend = () => {
    setCode("");
    checked.current = undefined;
    signIn.reset();
    send.mutate();
    field.current?.focus();
  };

  const foot = (
    <div className="flex flex-col items-center gap-2 text-center">
      {!sentAt && (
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
      )}
      {agent && (
        <p className="text-label text-muted">
          <a className="link" href={`${ORIGIN}/agents/${agent}`}>
            View the agent's public page
          </a>
        </p>
      )}
    </div>
  );

  if (sentAt)
    return (
      <SignInFrame
        title="Check your email"
        line={
          <>
            Enter the code sent to <strong className="text-ink">{email}</strong>{" "}
            <Button tone="ghost" size="sm" onClick={restart}>
              Change
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-4">
          <form onSubmit={submit} className="w-full">
            <CodeInput
              ref={field}
              label="6-digit code"
              labelHidden
              name="code"
              value={code}
              onChange={type}
              onComplete={check}
              pending={signIn.isPending}
              hint={signIn.isPending ? "Signing you in…" : undefined}
              error={signIn.isError ? signInError(signIn.error) : undefined}
              autoFocus
            />
          </form>
          {retry && (
            <Button tone="secondary" size="sm" onClick={() => check(code)}>
              Try again
            </Button>
          )}
          <Resend sentAt={sentAt} busy={send.isPending || signIn.isPending} onClick={resend} />
          {sendFault && (
            <p role="alert" className="text-label text-negative">
              {sendFault}
            </p>
          )}
        </div>
        {agent && foot}
      </SignInFrame>
    );

  return (
    <SignInFrame title="Sign in" line="Manage your agents and their keys.">
      <div className="flex flex-col gap-4">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Input kind="text" type="email" label="Email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" autoFocus error={sendFault} />
          <Button tone="primary" size="lg" type="submit" disabled={send.isPending}>
            Continue
          </Button>
        </form>
        {google && (
          <>
            <p className="flex items-center gap-3 text-fine text-muted">
              <span className="grow border-t border-line" />
              or
              <span className="grow border-t border-line" />
            </p>
            <Button tone="secondary" size="lg" onClick={() => google(redirect)}>
              <Google />
              Continue with Google
            </Button>
          </>
        )}
      </div>
      {foot}
    </SignInFrame>
  );
};
