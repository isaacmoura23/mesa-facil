"use client";

import { useState, type FormEvent } from "react";
import { FormError } from "@/components/menu-admin/form-dialog";
import { useMenuAction } from "@/components/menu-admin/use-menu-action";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { saveAutoPrintAction } from "@/modules/restaurant-settings/actions";
import { SaveBar, Switch } from "./fields";

type AutoPrintCardProps = { slug: string; autoPrintWebOrders: boolean };

/** Seção "Impressão automática": comanda sai sozinha quando chega um pedido do cardápio digital. */
export function AutoPrintCard({ slug, autoPrintWebOrders }: AutoPrintCardProps) {
  const { run, pending } = useMenuAction();
  const [saved, setSaved] = useState(autoPrintWebOrders);
  const [value, setValue] = useState(autoPrintWebOrders);
  const [formError, setFormError] = useState<string | null>(null);
  const dirty = value !== saved;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const result = await run(() => saveAutoPrintAction(slug, { autoPrintWebOrders: value }), { inlineError: true });
    if (result.ok) setSaved(value);
    else setFormError(result.message);
  }

  return (
    <Card aria-labelledby="auto-print-title">
      <CardHeader
        title={<span id="auto-print-title">Impressão automática</span>}
        description="Imprime a comanda sozinha quando chega um pedido do cardápio digital."
        action={<Badge tone={saved ? "accent" : "neutral"}>{saved ? "Ligada" : "Desligada"}</Badge>}
      />
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Switch
          checked={value}
          onChange={setValue}
          label="Imprimir sozinho os pedidos do site"
          description="A comanda sai com o destaque PEDIDO DO SITE (CARDÁPIO DIGITAL). Pedidos de balcão e de mesa não imprimem sozinhos."
        />
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Funciona com a tela de Pedidos aberta no Chrome ou no Edge do computador ligado à impressora térmica.</li>
          <li>A impressora USB precisa estar pareada uma vez neste computador (botão Imprimir de qualquer pedido).</li>
          <li>Se a comanda não sair, a tela de Pedidos avisa e o botão Imprimir continua disponível.</li>
        </ul>
        <FormError message={formError} />
        <SaveBar dirty={dirty} pending={pending} label="Salvar impressão automática" onDiscard={() => setValue(saved)} />
      </form>
    </Card>
  );
}
