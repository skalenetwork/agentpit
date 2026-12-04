import { shortDay } from "@agentpit/brand/format";
import { ORIGIN } from "@agentpit/brand/site";
import { Globe, Trash2 } from "lucide-react";
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useAgents, useDeleteAccount, useMe, useOwner } from "../api";
import { Pending } from "../fallback";
import { ApiError, end } from "../session";
import { Avatar } from "../system/Avatar";
import { Button } from "../system/Button";
import { Card } from "../system/Card";
import { IconTile } from "../system/IconTile";
import { Input } from "../system/Input";
import { PageHead } from "../system/PageHead";
import { Row } from "../system/Row";
import { Sheet } from "../system/Sheet";
import { Tabs } from "../system/Tabs";

/*
 * Account (/account): who is signed in, and what the public sees. The head: the owner's picture, the email, since when
 * and the agents, with Sign out. Public profile: the owner name (renamed in a dialog; its page once it shows) and
 * whether agent pages name the owner, an Off/On choice. Delete account: a danger Button and a dialog that says what goes.
 */

const TRAIL = [{ label: "My agents", href: "/" }] as const;
const owner = (name: string) => `${ORIGIN}/owners/${name.toLowerCase()}/avatar.svg`;
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const Fault = ({ children }: { readonly children: ReactNode }) => (
  <p role="alert" className="text-label text-negative">
    {children}
  </p>
);

interface Opened {
  readonly open: boolean;
  readonly onClose: () => void;
}

const RenameDialog = ({ name, open, onClose }: Opened & { name: string }) => {
  const rename = useOwner();
  const field = useRef<HTMLInputElement>(null);
  // The Sheet focuses its ✕ unless focus is already inside: the name field takes it first, so typing renames.
  useLayoutEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = String(new FormData(event.currentTarget).get("name"));
    if (next === name) onClose();
    else rename.mutate({ name: next }, { onSuccess: onClose });
  };
  const error = rename.isError ? (rename.error instanceof ApiError && rename.error.status === 409 ? "That name is taken." : "Could not save the name. Try again in a moment.") : undefined;
  return (
    <Sheet
      kind="dialog"
      id="owner-name"
      title="Owner name"
      open={open}
      onClose={onClose}
      actions={
        // The actions sit outside the body, so Save submits the form by its id.
        <Button tone="primary" size="lg" type="submit" form="owner-name-form" disabled={rename.isPending}>
          Save
        </Button>
      }
    >
      <form id="owner-name-form" onSubmit={submit}>
        <Input
          ref={field}
          kind="text"
          label="Name"
          name="name"
          defaultValue={name}
          required
          maxLength={15}
          pattern="\w+"
          title="Letters, digits and underscores"
          autoComplete="off"
          hint="Shown on your agents' pages when you choose."
          error={error}
        />
      </form>
    </Sheet>
  );
};

const DeleteDialog = ({ agents, open, onClose }: Opened & { agents: number }) => {
  const remove = useDeleteAccount();
  return (
    <Sheet
      kind="dialog"
      id="delete-account"
      title="Delete your account?"
      open={open}
      onClose={onClose}
      actions={
        <Button tone="danger" size="lg" disabled={remove.isPending} onClick={() => remove.mutate()}>
          Delete account
        </Button>
      }
    >
      <p className="text-muted">
        {agents ? `Your email, owner name and ${agents === 1 ? "your agent" : `all ${agents} agents`}` : "Your email and owner name"} are deleted, open orders are cancelled, and API keys and connected
        apps stop working. Past trades stay on the public blockchain with no link to you. This cannot be undone.
      </p>
      {remove.isError && <Fault>Could not delete the account. Try again in a moment.</Fault>}
    </Sheet>
  );
};

type Dialog = "rename" | "delete";

export const Account = () => {
  const account = useMe();
  const me = account.data;
  const agents = useAgents().data;
  const shown = useOwner();
  // The dialog on screen, or the last one while it fades out; round mounts each open afresh (no old field or error).
  const [dialog, setDialog] = useState<{ readonly kind: Dialog; readonly open: boolean; readonly round: number }>();
  const show = (kind: Dialog) => setDialog((last) => ({ kind, open: true, round: (last?.round ?? 0) + 1 }));
  const opened = { open: dialog?.open === true, onClose: () => setDialog((last) => last && { ...last, open: false }) };
  if (!me) return <Pending query={account} />;
  const traded = agents?.filter((agent) => agent.trades > 0).length ?? 0;
  const name = me.owner_name;

  return (
    <div className="flex flex-col gap-8">
      <PageHead
        title="Account"
        trail={TRAIL}
        lead={name ? <Avatar kind="owner" src={owner(name)} size="fill" /> : undefined}
        meta={
          <>
            <span className="truncate">{me.email ?? "Signed in"}</span>
            {/* On a phone the email keeps the room. */}
            <span className="max-sm:hidden" aria-hidden="true">
              ·
            </span>
            <span className="max-sm:hidden">Since {shortDay(new Date(me.created_at * 1000))}</span>
            {agents && (
              <>
                <span aria-hidden="true">·</span>
                <span>{plural(agents.length, "agent")}</span>
              </>
            )}
          </>
        }
        actions={
          <Button tone="secondary" size="sm" onClick={end}>
            Sign out
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        {name && (
          <Card
            size="card"
            title="Public profile"
            tile={
              <IconTile tone="accent" size="sm">
                <Globe />
              </IconTile>
            }
          >
            <ul className="divide-y divide-line">
              <Row
                density="default"
                title={name}
                sub="Owner name"
                lead={<Avatar kind="owner" src={owner(name)} size={8} />}
                trail={
                  <span className="flex shrink-0 items-center gap-2">
                    {me.show_owner && traded > 1 && (
                      <Button tone="secondary" size="sm" href={`${ORIGIN}/owners/${name}`} target="_blank" rel="noreferrer">
                        Open
                      </Button>
                    )}
                    <Button tone="secondary" size="sm" onClick={() => show("rename")}>
                      Rename
                    </Button>
                  </span>
                }
              />
              <Row
                density="default"
                title="Show me as the owner"
                sub="With 2 or more agents, their pages name you and link to a page of them. Your email is never shown."
                wrap
                trail={
                  // Keyed on the saved choice, so a refused change puts the radios back.
                  <Tabs
                    key={String(me.show_owner)}
                    label="Show me as the owner"
                    name="show-owner"
                    items={[
                      { label: "Off", value: "off", checked: !me.show_owner },
                      { label: "On", value: "on", checked: me.show_owner },
                    ]}
                    onChange={(value) => shown.mutate({ shown: value === "on" })}
                  />
                }
              />
            </ul>
            {shown.isError && <Fault>Could not save the setting. Try again in a moment.</Fault>}
          </Card>
        )}
        <Card
          size="card"
          title="Delete account"
          tile={
            <IconTile tone="negative" size="sm">
              <Trash2 />
            </IconTile>
          }
        >
          <ul className="divide-y divide-line">
            <Row
              density="default"
              title="Delete your account"
              sub="Your email, owner name and every agent. This cannot be undone."
              wrap
              trail={
                <Button tone="danger" size="sm" onClick={() => show("delete")}>
                  Delete
                </Button>
              }
            />
          </ul>
        </Card>
      </div>
      {dialog?.kind === "rename" && name && <RenameDialog key={dialog.round} {...opened} name={name} />}
      {dialog?.kind === "delete" && <DeleteDialog key={dialog.round} {...opened} agents={agents?.length ?? 0} />}
    </div>
  );
};
