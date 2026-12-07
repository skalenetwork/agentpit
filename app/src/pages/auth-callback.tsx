import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { attributionOf } from "../attribution";
import { callbackCode, callbackError, takeRedirect, takeState } from "../auth";
import { open, type Session, start } from "../session";
import { Button } from "../system/Button";
import { SignInFrame } from "./sign-in";

/* The way back from Google: the sign-in's centred frame, saying it signs you in, or why it could not, with the way back. */

let exchange: Promise<Session> | undefined;

const complete = () => {
  const state = takeState();
  const code = callbackCode(location.search, state);
  exchange ??= code ? open<Session>("/auth/callback", "POST", { code, attribution: attributionOf(state) }) : Promise.reject();
  return exchange;
};

export const AuthCallback = () => {
  const navigate = useNavigate();
  const [fault, setFault] = useState<string>();

  useEffect(() => {
    complete().then(
      (session) => {
        start(session);
        return navigate({ href: takeRedirect(), replace: true });
      },
      (error) => setFault(callbackError(error)),
    );
  }, [navigate]);

  return (
    <SignInFrame
      title={fault ? "Could not sign you in" : "Signing you in"}
      line={
        <span role={fault ? "alert" : "status"} aria-busy={!fault}>
          {fault ?? "One moment: your account is on its way."}
        </span>
      }
    >
      {fault && (
        <Button tone="primary" size="lg" onClick={() => navigate({ to: "/sign-in", search: { redirect: undefined }, replace: true })}>
          Back to sign in
        </Button>
      )}
    </SignInFrame>
  );
};
