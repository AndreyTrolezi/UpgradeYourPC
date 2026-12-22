import { useState } from "react";
import { measureClearance, type RulerAxis } from "@/app/lib/visual-lab";
import type { Part } from "@/app/lib/types";

const mm = (value: number) => value.toLocaleString("pt-BR", { maximumSignificantDigits: 12 }) + " mm";

export function ClearanceRuler({ gpu, cooler, chassis, initialAxis }: {
  gpu?: Part;
  cooler?: Part;
  chassis?: Part;
  initialAxis: RulerAxis;
}) {
  const [axis, setAxis] = useState(initialAxis);
  const isGpu = axis === "gpu";
  const part = isGpu ? gpu : cooler;
  const { size, limit, gap, unsupported } = measureClearance(axis, part, chassis);
  const missing = [];
  if (!part) missing.push(isGpu ? "placa de vídeo" : "cooler");
  else if (size === null) missing.push(isGpu ? "comprimento da GPU" : "altura do cooler");
  if (!chassis) missing.push("gabinete");
  else if (limit === null) missing.push(isGpu ? "limite frontal do gabinete" : "limite lateral do gabinete");

  return <section aria-label="Régua de folgas" className="rounded-xl border border-cyan-900 bg-slate-900 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-950 p-1">
        {(["gpu","cooler"] as const).map(id =>
          <button key={id} type="button" aria-pressed={axis===id} onClick={()=>setAxis(id)}
            className="rounded-md px-3 py-2 text-slate-300 aria-pressed:bg-cyan-900 aria-pressed:text-cyan-100">
            {id==="gpu" ? "GPU e frente" : "Cooler e lateral"}
          </button>)}
      </div>
      <output className={"font-semibold tabular-nums "+(gap===null || gap===0 ? "text-amber-300" : gap<0 ? "text-rose-300" : "text-emerald-300")}>
        {unsupported ? "Não se aplica a AIO" : gap===null ? "Dados ausentes" :
          gap<0 ? "Incompatível · excesso de "+mm(-gap) :
          gap===0 ? "No limite · 0 mm de folga" : "Compatível · folga de "+mm(gap)}
      </output>
    </div>
    <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs leading-5 text-slate-300">
      <span>{part?.name ?? (isGpu ? "Sem GPU" : "Sem cooler")} {size!==null && <b className="text-cyan-200">· {mm(size)}</b>}</span>
      <span>{chassis?.name ?? "Sem gabinete"} {limit!==null && <b className="text-white">· limite de {mm(limit)}</b>}</span>
    </div>
    {size!==null && limit!==null && gap!==null ?
      <>
        <div aria-hidden="true" className="relative my-3 h-5 rounded-sm bg-slate-800">
          <div className="absolute inset-y-0 left-0 rounded-l-sm bg-cyan-600"
            style={{width:100*Math.min(size,limit)/Math.max(size,limit)+"%"}}/>
          <div className={"absolute inset-y-0 right-0 rounded-r-sm "+(gap<0?"bg-rose-500":"bg-emerald-400")}
            style={{width:100*Math.abs(gap)/Math.max(size,limit)+"%"}}/>
          <div className="absolute inset-x-0 top-0 h-2" style={{background:"repeating-linear-gradient(90deg,#07152699 0 1px,transparent 1px 2.5%)"}}/>
          <div className="absolute -inset-y-1 border-r-2 border-white" style={{right:100*Math.max(0,-gap)/Math.max(size,limit)+"%"}}/>
        </div>
        <p className="text-xs leading-5 text-slate-300">Medição aproximada pelas dimensões cadastradas. A linha branca marca o limite do gabinete. Confirme as medidas reais e possíveis obstruções.</p>
      </> :
      <p className="mt-3 text-xs text-amber-200">{unsupported
        ? "Para um AIO, confira o espaço de instalação do radiador."
        : "Sem cálculo. Verifique os dados de "+missing.join(" e ")+"."}</p>}
  </section>;
}
