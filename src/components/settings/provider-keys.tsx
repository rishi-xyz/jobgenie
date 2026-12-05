"use client";

import { CheckCircle2, KeyRound, Loader2, Trash2, TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { removeKey, saveKey, testKey } from "@/actions/ai-settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AiProvider } from "@/generated/prisma/enums";
import type { ProviderKeySummary } from "@/server/ai/keys";

/**
 * BYOK key management.
 *
 * The input is `type="password"` and is cleared the moment the save succeeds.
 * Nothing in this component ever receives a stored key back from the server —
 * the only key material it holds is what the user just typed.
 */

const PROVIDERS: {
  value: Extract<AiProvider, "OPENROUTER" | "GOOGLE" | "OPENAI_COMPATIBLE">;
  label: string;
  help: string;
  where: string;
}[] = [
  {
    value: "OPENROUTER",
    label: "OpenRouter",
    help: "One key, hundreds of models. The best default.",
    where: "openrouter.ai/keys",
  },
  {
    value: "GOOGLE",
    label: "Google AI Studio",
    help: "Gemini models. Has its own generous free tier.",
    where: "aistudio.google.com/apikey",
  },
  {
    value: "OPENAI_COMPATIBLE",
    label: "OpenAI",
    help: "GPT models, billed to your OpenAI account.",
    where: "platform.openai.com/api-keys",
  },
];

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function ProviderKeys({ keys }: { keys: ProviderKeySummary[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [provider, setProvider] = useState<(typeof PROVIDERS)[number]["value"]>("OPENROUTER");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const selected = PROVIDERS.find((p) => p.value === provider)!;

  const onSave = async () => {
    if (!apiKey.trim()) {
      toast.error("Paste a key first");
      return;
    }

    setBusy("save");
    try {
      // The server validates against the provider before storing, so a
      // successful return means the key actually works.
      await saveKey({ provider, apiKey });
      setApiKey("");
      toast.success(`${selected.label} key saved and verified`);
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save that key");
    } finally {
      setBusy(null);
    }
  };

  const onTest = async (target: AiProvider) => {
    setBusy(`test:${target}`);
    try {
      const result = await testKey(target);
      if (result.ok) toast.success("Key is working");
      else toast.error(`Key failed: ${result.reason ?? "unknown reason"}`);
      startTransition(() => router.refresh());
    } catch {
      toast.error("Could not test that key");
    } finally {
      setBusy(null);
    }
  };

  const onRemove = async (target: AiProvider) => {
    setBusy(`remove:${target}`);
    try {
      await removeKey(target);
      toast.success("Key removed");
      startTransition(() => router.refresh());
    } catch {
      toast.error("Could not remove that key");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Your API keys</CardTitle>
          <CardDescription>
            Keys are encrypted with AES-256-GCM before they are stored, are never returned to the
            browser, and are never written to logs. Requests made with your key are recorded for
            your usage history but are not subject to the daily cap.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {keys.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No keys yet. You are on the shared free tier.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {keys.map((key) => {
                const meta = PROVIDERS.find((p) => p.value === key.provider);
                return (
                  <li key={key.id} className="flex flex-wrap items-center gap-3 p-4">
                    <KeyRound
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{meta?.label ?? key.provider}</span>
                        <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                          ••••{key.last4}
                        </code>
                        {key.status === "ACTIVE" ? (
                          <Badge variant="secondary" className="gap-1">
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                            Active
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="gap-1">
                            <TriangleAlert className="size-3" aria-hidden="true" />
                            {key.status === "INVALID" ? "Rejected" : "Revoked"}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Added {formatter.format(key.createdAt)}
                        {key.lastUsedAt ? ` · last used ${formatter.format(key.lastUsedAt)}` : ""}
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null || isPending}
                        onClick={() => onTest(key.provider)}
                      >
                        {busy === `test:${key.provider}` ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : null}
                        Test
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${meta?.label ?? key.provider} key`}
                        disabled={busy !== null || isPending}
                        onClick={() => onRemove(key.provider)}
                      >
                        {busy === `remove:${key.provider}` ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="size-4" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add a key</CardTitle>
          <CardDescription>
            The key is checked against the provider before it is saved, so you will know immediately
            if it is wrong.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
            <div className="space-y-2">
              <Label htmlFor="provider">Provider</Label>
              <Select
                value={provider}
                onValueChange={(value) => setProvider(value as (typeof PROVIDERS)[number]["value"])}
              >
                <SelectTrigger id="provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDERS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="apiKey">API key</Label>
              <Input
                id="apiKey"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="Paste your key"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {selected.help} Get one at <span className="font-mono">{selected.where}</span>.
              </p>
            </div>
          </div>

          <Button disabled={busy !== null || isPending || !apiKey.trim()} onClick={onSave}>
            {busy === "save" ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : null}
            {busy === "save" ? "Verifying..." : "Save key"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
