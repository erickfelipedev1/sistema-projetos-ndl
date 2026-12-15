import { createClient } from "@/lib/supabase/server";
import type { PortalDados } from "@/lib/types";
import PortalView from "@/components/portal/PortalView";

export const dynamic = "force-dynamic";

export default async function PortalPreview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("portal_processos", { p_cliente_id: id });
  // o portal tem fundo próprio (escuro): ocupa a área de conteúdo inteira
  return (
    <div className="-mx-5 -my-5 xl:-mx-7">
      <PortalView dados={data as PortalDados} modo="previa" voltarHref={`/clientes/${id}`} />
    </div>
  );
}
