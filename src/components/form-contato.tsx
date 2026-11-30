"use client";

import Link from "next/link";

import { Seta } from "@/components/blocos";
import { medir } from "@/components/medicao";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { linkWhatsApp } from "@/lib/whim";

const estiloCampo = "rounded-xl bg-background px-3.5";

/**
 * Monta a mensagem e abre a conversa com a Whim no WhatsApp. O site não envia nem guarda nada
 * (decisão do Gabriel, 30/11): os campos, todos opcionais, só entram no texto pronto.
 */
export function FormContato({ className }: { className?: string }) {
  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const campo = (nome: string) => String(dados.get(nome) ?? "").trim();
    const [nome, empresa, mensagem] = [campo("nome"), campo("empresa"), campo("mensagem")];
    const quem = nome ? ` Sou ${nome}${empresa ? ` da ${empresa}` : ""}.` : empresa ? ` Falo da ${empresa}.` : "";
    const texto = `Olá, Whim!${quem} ${mensagem || "Quero um orçamento."}`;
    medir("contato_whatsapp", { origem: "formulario" });
    window.open(linkWhatsApp(texto), "_blank", "noopener,noreferrer");
  }

  return (
    <form onSubmit={enviar} className={className}>
      <FieldGroup className="gap-5">
        <Field>
          <FieldLabel htmlFor="c-nome">Nome</FieldLabel>
          <Input id="c-nome" name="nome" autoComplete="name" placeholder="Opcional" maxLength={120} className={cn(estiloCampo, "h-12")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="c-empresa">Empresa ou escola</FieldLabel>
          <Input id="c-empresa" name="empresa" autoComplete="organization" placeholder="Opcional" maxLength={120} className={cn(estiloCampo, "h-12")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="c-mensagem">O que você precisa?</FieldLabel>
          <Textarea
            id="c-mensagem"
            name="mensagem"
            rows={3}
            maxLength={1800}
            placeholder="Ex.: 80 camisetas para um evento em março"
            className={cn(estiloCampo, "min-h-24 py-3")}
          />
        </Field>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Quais dados, por quanto tempo e como pedir para apagar:{" "}
          <Link href="/privacidade" className="font-medium text-foreground underline underline-offset-4">
            Política de privacidade
          </Link>
          .
        </p>
        <Button type="submit" size="xl" className="mt-1 w-full">
          Enviar pelo WhatsApp <Seta />
        </Button>
      </FieldGroup>
    </form>
  );
}
