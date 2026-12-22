"use client";

import { Canvas, ThreeEvent, useFrame } from "@react-three/fiber";
import { Edges, Line, OrbitControls } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ANCHORS, EXPLODED, SHOWCASE, FAN_DEPTH, FRONT_FAN_SCALE, GPU_BODY, GPU_REAR, gpuFit, placed, type Point3 } from "@/app/roadmap-lab/scene-layout";
import type { Part } from "@/app/lib/types";
import { CameraFrame, type ViewRequest } from "./camera-frame";
import { ClearanceRuler } from "./clearance-ruler";
import { measureClearance } from "@/app/lib/visual-lab";
import { Focus, Maximize, Minus, Plus, Ruler } from "lucide-react";
import type { Group } from "three";
import { assemblyGuideSteps, visibleAssemblyPart, type AssemblyGuideStep, type AssemblyPart, type AssemblyStepId } from "@/app/lib/assembly-guide";
import { AssemblyGuideControls } from "@/app/roadmap-lab/assembly-guide-controls";
import { canDisplayPanel, inspectionLoop, keepInspectionCamera, modeDescription, presentPart, type VisualMode } from "@/app/roadmap-lab/visual-mode-rules";

type PartId = "case" | "motherboard" | "gpu" | "cooler" | "ram" | "psu";
type Mode = VisualMode;

const PARTS: Record<PartId, { name: string; description: string; attachment: string }> = {
  case: { name: "Gabinete", description: "Estrutura, bandeja da placa-mãe, suporte frontal de fans, slots traseiros e compartimento da fonte.", attachment: "Chassi e suportes de instalação" },
  motherboard: { name: "Placa-mãe", description: "PCB, socket, VRM, slots de memória, PCIe x16 e conectores ilustrativos.", attachment: "Bandeja e espaçadores do gabinete" },
  gpu: { name: "Placa de vídeo", description: "Modelo genérico dual-fan: PCB horizontal, ventoinhas voltadas para baixo, bracket traseiro e contato PCIe.", attachment: "Slot PCIe x16 e bracket traseiro" },
  cooler: { name: "Cooler", description: "Conjunto tower com aletas, heatpipes e ventoinha alinhado ao socket do processador.", attachment: "Socket da CPU e kit de fixação" },
  ram: { name: "Memória RAM", description: "Dois módulos DIMM verticais em posições de slots da placa-mãe.", attachment: "Slots DIMM A2 e B2" },
  psu: { name: "Fonte", description: "Fonte ATX no compartimento inferior, com ventoinha voltada para a entrada de ar inferior.", attachment: "Compartimento inferior da fonte" },
};

type VisualProps = { selected: PartId; isolate: boolean; xray: boolean; onPick: (id: PartId) => void };
type BoxProps = VisualProps & {
  id: PartId; position: Point3; size: Point3; color: string;
  opacity?: number; metallic?: number; outline?: boolean;
};
function BoxPart({ id, position, size, color, selected, isolate, xray, onPick, opacity = 1, metallic = .3, outline = false }: BoxProps) {
  const presentation = presentPart(id, selected, xray ? "xray" : "assembled", isolate, opacity);
  if (!presentation.visible) return null;
  return <mesh userData={{part:id}} position={position} castShadow={presentation.depthWrite} receiveShadow
    onClick={presentation.pickable ? (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if(e.delta < 5) onPick(id); } : undefined}>
    <boxGeometry args={size}/>
    {xray && selected !== id
      ? <meshBasicMaterial color="#829bb6" transparent opacity={presentation.opacity} depthWrite={false}/>
      : <meshStandardMaterial color={color} emissive={selected===id && color!=="#ff334d" ? "#064459" : "#000000"} metalness={metallic} roughness={.52}
      transparent={presentation.opacity < 1} opacity={presentation.opacity} depthWrite={presentation.depthWrite}/>}
    {selected === id && outline && <Edges color="#67e8f9" threshold={18}/>}
  </mesh>;
}
function Fan({ id, position, rotation = [0,0,0], scale = 1, visual }: {
  id: PartId; position: Point3; rotation?: Point3; scale?: number; visual: VisualProps;
}) {
  const presentation = presentPart(id, visual.selected, visual.xray ? "xray" : "assembled", visual.isolate);
  if (!presentation.visible) return null;
  const material = (color: string) => visual.xray && visual.selected !== id
    ? <meshBasicMaterial color="#829bb6" transparent opacity={presentation.opacity} depthWrite={false}/>
    : <meshStandardMaterial color={color} metalness={.45} roughness={.35}
    transparent={presentation.opacity < 1} opacity={presentation.opacity} depthWrite={presentation.depthWrite}/>;
  return <group userData={{part:id}} position={position} rotation={rotation} scale={scale}
    onClick={presentation.pickable ? (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if(e.delta < 5) visual.onPick(id); } : undefined}>
    {([[-.37,0,.07,.76],[.37,0,.07,.76],[0,.37,.76,.07],[0,-.37,.76,.07]] as const).map(([x,y,w,h],i)=>
      <mesh position={[x,y,0]} key={i}><boxGeometry args={[w,h,FAN_DEPTH]}/>{material(visual.selected === id ? "#67e8f9" : "#334155")}</mesh>)}
    <mesh><torusGeometry args={[.29,.025,10,36]}/>{material("#64748b")}</mesh>
    {Array.from({ length: 7 },(_,i) => {
      const a = i * Math.PI * 2 / 7;
      return <mesh key={i} position={[Math.cos(a)*.17,Math.sin(a)*.17,.02]} rotation={[0,0,a+.55]}>
        <boxGeometry args={[.26,.10,.026]}/>{material("#94a3b8")}
      </mesh>;
    })}
    <mesh rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[.085,.085,.09,20]}/>{material("#0f172a")}</mesh>
  </group>;
}

function CaseGeometry({ visual, panel, shroud }: { visual: VisualProps; panel: boolean; shroud: boolean }) {
  const b = (position: Point3,size: Point3,color="#283649", opacity=1, outline=false) =>
    <BoxPart key={position.join(":")} {...visual} id="case" position={position} size={size} color={color} opacity={opacity} metallic={.72} outline={outline}/>;
  return <group>
    {b([0,-2.03,0],[3.6,.13,2.15],"#48566b",1,true)}
    {b([0,2.03,0],[3.6,.12,2.15],"#48566b",1,true)}
    {b([0,0,-1.03],[3.6,4.1,.10],"#1e293b")}
    {b([-1.74,0,-.99],[.12,4.15,.13],"#64748b")}
    {b([-1.74,0,1.02],[.12,4.15,.13],"#64748b")}
    {b([1.74,0,-.99],[.12,4.15,.13],"#64748b")}
    {b([1.74,0,1.02],[.12,4.15,.13],"#64748b")}
    {b([0,2.02,1.02],[3.6,.10,.12],"#64748b")}
    {b([0,-2.02,1.02],[3.6,.10,.12],"#64748b")}
    {b([-1.75,-.6,.28],[.11,.66,1.35],"#64748b")}
    {[-1.1,-1.32,-1.54,-1.76].map(y=>b([-1.74,y,.29],[.10,.045,1.30],"#94a3b8"))}
    {[[-1.28,-2.15,-.64],[1.28,-2.15,-.64],[-1.28,-2.15,.64],[1.28,-2.15,.64]].map((p,i)=>b(p as Point3,[.30,.16,.32],"#0f172a"))}
    {shroud && <group>
      {b([0,SHOWCASE.shroudY,0],[3.28,.06,1.8],"#334155",visual.selected==="psu" ? .25 : .75)}
      {b([0,-1.57,.89],[3.28,.88,.08],"#1e293b",visual.selected==="psu" ? .12 : .36)}
    </group>}
    {b([1.73,0,-.72],[.08,3.62,.09],"#64748b")}
    {b([1.73,0,.69],[.08,3.62,.09],"#64748b")}
    {b([1.73,1.82,-.02],[.08,.09,1.54],"#64748b")}
    {b([1.73,-1.82,-.02],[.08,.09,1.54],"#64748b")}
    {[-.02,.82,-.85].map(y=>b([1.72,y,-.02],[.055,.045,1.51],"#475569",.7))}
    {canDisplayPanel(visual.xray ? "xray" : "assembled",visual.isolate,visual.selected,panel) && <group>
      {b([0,0,1.08],[3.56,4.06,.045],"#93c5fd",.36)}
      {b([0,1.99,1.09],[3.52,.07,.08],"#64748b")}
      {b([0,-1.99,1.09],[3.52,.07,.08],"#64748b")}
    </group>}
  </group>;
}

function Motherboard({ visual, exploded, strength }: { visual: VisualProps; exploded: boolean; strength: number }) {
  const b = (pos: Point3, size: Point3, color: string, outline=false) =>
    <BoxPart key={pos.join(":")} {...visual} id="motherboard" position={pos} size={size} color={color} metallic={.48} outline={outline}/>;
  return <group position={placed(ANCHORS.motherboard,exploded,EXPLODED.motherboard,strength)}>
    {b([0,0,0],[2.25,2.6,.085],"#07504c",true)}
    {b([-.27,.18,.066],[.72,.72,.09],"#1e293b",true)}
    {b([-.27,.18,.124],[.54,.54,.018],"#94a3b8")}
    {b([-1.02,.11,.12],[.16,1.65,.25],"#64748b")}
    {b([-.51,1.15,.14],[1.32,.20,.25],"#64748b")}
    {b([.78,-.62,.14],[.33,.34,.19],"#334155")}
    {b([.86,.94,.13],[.14,.38,.19],"#0f172a")}
    {Array.from({length:8},(_,i)=>b([-.89+i*.19,1.13,.23],[.06,.15,.06],"#94a3b8"))}
    {[.70,.90].map(x=>b([x,.36,.12],[.07,1.27,.14],"#0f172a"))}
    {[-.75,-.95].map(y=>b([-.18,y,.10],[1.63,.07,.14],"#0f172a"))}
    {b([-.18,-.83,.18],[1.61,.02,.04],"#d6b250")}
    {Array.from({length:4},(_,i)=>b([.90,-.19+i*.13,.14],[.25,.065,.14],"#0f172a"))}
    {Array.from({length:9},(_,i)=>b([-.95+(i%3)*.18,-1.18+Math.floor(i/3)*.14,.09],[.06,.065,.08],"#0f172a"))}
  </group>;
}

function Cooler({ visual, exploded, strength }: { visual: VisualProps; exploded: boolean; strength: number }) {
  const b = (pos: Point3,size: Point3,color: string) => <BoxPart key={pos.join(":")} {...visual} id="cooler" position={pos} size={size} color={color} metallic={.84}/>;
  return <group position={placed(ANCHORS.cpuSocket,exploded,EXPLODED.cpu,strength)}>
    {b([0,0,.18],[.70,.76,.31],"#475569")}
    {/* Overlapping transparent fins would obscure the part behind them. */}
    {visual.xray && visual.selected !== "cooler"
      ? b([0,0,.376],[.80,.86,.388],"#94a3b8")
      : Array.from({length:13},(_,i)=>b([0,0,.19+i*.031],[.80,.86,.016],"#94a3b8"))}
    {[-.25,0,.25].map(x=>b([x,0,.44],[.042,.98,.042],"#d6aa65"))}
    <Fan id="cooler" position={[0,0,.69]} scale={.90} visual={visual}/>
  </group>;
}
function Memory({ visual, exploded, strength }: { visual: VisualProps; exploded: boolean; strength: number }) {
  const b=(pos:Point3,size:Point3,color:string,outline=false)=><BoxPart key={pos.join(":")} {...visual} id="ram" position={pos} size={size} color={color} metallic={.38} outline={outline}/>;
  return <group position={placed([0,0,0],exploded,EXPLODED.memory,strength)}>
    {[ANCHORS.ramA2,ANCHORS.ramB2].map((p,i)=><group key={i} position={p}>
      {b([0,0,.09],[.115,1.12,.16],"#0f766e",true)}
      {b([0,.61,.09],[.13,.10,.18],"#94a3b8")}
      {Array.from({length:5},(_,j)=>b([0,-.37+j*.18,.19],[.09,.10,.018],"#0f172a"))}
    </group>)}
  </group>;
}

function GPU({ gpu, fit, visual, exploded, strength }: { gpu?: Part; fit: ReturnType<typeof gpuFit>; visual: VisualProps; exploded: boolean; strength: number }) {
  if(!gpu)return null;
  // Exploded positions use fixed inspection envelopes. Keep the bracket and
  // slot anchored and the fans circular when the installed housing changes.
  const { body, excess } = exploded ? gpuFit(0, 0) : fit;
  const scale = body / GPU_BODY;
  const along = (x:number) => GPU_REAR + (x - GPU_REAR) * scale;
  const b = (pos:Point3,size:Point3,color:string,outline=false)=>
    <BoxPart key={pos.join(":")} {...visual} id="gpu" position={pos} size={size} color={color} metallic={.72} outline={outline}/>;
  return <group position={placed(ANCHORS.pcieX16,exploded,EXPLODED.gpu,strength)}>
    {b([GPU_REAR+body/2,-.24,.53],[body,.37,.96],"#111827",true)}
    {b([along(1.08),-.02,.53],[2.42*scale,.065,.92],"#475569")}
    {b([along(1.08),.02,.09],[1.70*scale,.05,.18],"#0e7490")}
    {b([along(1.08),.06,.02],[1.53*scale,.035,.06],"#d6b250")}
    {excess > 0 && b([GPU_REAR+body+excess/2,-.24,.53],[excess,.37,.96],"#ff334d")}
    {b([-.18,-.21,.52],[.09,.55,1.10],"#94a3b8",true)}
    {[-.19,-.42,-.65].map(y=>b([-.24,y,.52],[.09,.05,.99],"#64748b"))}
    {[.52,1.65].map(x=>
      <Fan key={x} id="gpu" position={[along(x),-.465,.52]} rotation={[Math.PI/2,0,0]} scale={.93*Math.min(1,scale)} visual={visual}/>)}
    {b([along(1.06),-.25,1.04],[2.38*scale,.18,.045],"#334155")}
    {b([along(1.61),-.01,.71],[.23,.10,.16],"#0f172a")}
  </group>;
}
function PSU({ visual, exploded, strength }: { visual: VisualProps; exploded: boolean; strength: number }) {
  const b=(pos:Point3,size:Point3,color:string,outline=false)=>
    <BoxPart key={pos.join(":")} {...visual} id="psu" position={pos} size={size} color={color} metallic={.77} outline={outline}/>;
  return <group position={placed(ANCHORS.psuBay,exploded,EXPLODED.psu,strength)}>
    {b([0,0,0],[1.34,.70,1.18],"#334155",true)}
    {b([0,.36,0],[1.31,.028,1.12],"#64748b")}
    <Fan id="psu" position={[0,-.365,0]} rotation={[Math.PI/2,0,0]} scale={.74} visual={visual}/>
    {Array.from({length:5},(_,i)=>b([.64,-.18+i*.09,0],[.025,.035,.81],"#0f172a"))}
  </group>;
}

function FlowArrow({ position, direction, color }: { position: Point3; direction: "left" | "up"; color: string }) {
  const rotation: Point3 = direction === "left" ? [0,0,Math.PI/2] : [0,0,0];
  return <group position={position} rotation={rotation}>
    <mesh position={[0,-.12,0]}><cylinderGeometry args={[.028,.028,.45,8]}/><meshBasicMaterial color={color} transparent opacity={.92} depthTest={false} depthWrite={false}/></mesh>
    <mesh position={[0,.17,0]}><coneGeometry args={[.095,.23,12]}/><meshBasicMaterial color={color} transparent opacity={.92} depthTest={false} depthWrite={false}/></mesh>
  </group>;
}
function Airflow() {
  return <group>
    {[-.60,.30,1.12].map(y=>[-.15,.52].map(z=><FlowArrow key={y+":"+z} position={[1.18,y,z]} direction="left" color="#38bdf8"/>))}
    <FlowArrow position={[-1.20,1.20,.35]} direction="left" color="#fb923c"/>
    {[.65,1.10].map(x=><FlowArrow key={x} position={[x,1.73,.3]} direction="up" color="#fb923c"/>)}
  </group>;
}

function ExplodedGuides({ strength, gpuAvailable, selected }: { strength: number; gpuAvailable: boolean; selected: PartId }) {
  const guides: Array<{ id: PartId; start: Point3; offset: Point3 }> = [
    { id: "motherboard", start: ANCHORS.motherboard, offset: EXPLODED.motherboard },
    { id: "cooler", start: ANCHORS.cpuSocket, offset: EXPLODED.cpu },
    { id: "ram", start: ANCHORS.ramA2, offset: EXPLODED.memory },
    { id: "gpu", start: ANCHORS.pcieX16, offset: EXPLODED.gpu },
    { id: "psu", start: ANCHORS.psuBay, offset: EXPLODED.psu },
  ];
  return <group>
    {guides.filter(g => gpuAvailable || g.id !== "gpu").map(g => {
      const active = g.id === selected;
      const color = active ? "#22d3ee" : "#829bb6";
      return <group key={g.id}>
        <Line points={[g.start,placed(g.start,true,g.offset,strength)]} color={color}
          dashed={!active} dashSize={.10} gapSize={.09} lineWidth={active ? 2.8 : 1.2}/>
        <mesh position={g.start} renderOrder={active ? 2 : 1}>
          <sphereGeometry args={[active ? .085 : .04,12,12]}/>
          <meshBasicMaterial color={color} depthTest={false} depthWrite={false}/>
        </mesh>
      </group>;
    })}
  </group>;
}

function CaseOutline({ visual, faint }: { visual: VisualProps; faint: boolean }) {
  if (visual.isolate && visual.selected !== "case") return null;
  return <mesh userData={{part:"case"}} position={[0,0,0]}>
    <boxGeometry args={[SHOWCASE.width, SHOWCASE.height, SHOWCASE.depth]}/>
    <meshBasicMaterial color="#0d1629" transparent opacity={0} depthWrite={false}/>
    <Edges color={visual.selected==="case" ? "#67e8f9" : (faint ? "#526781" : "#64748b")} threshold={15}/>
  </mesh>;
}

// Animate only the part introduced in the current tutorial stage.
// The translation is schematic and does not simulate connectors or real assembly forces.
const GUIDE_ENTRY: Record<AssemblyPart, Point3> = {
  case: [0,0,0],
  motherboard: [0,.2,1.35],
  ram: [0,1.20,.35],
  cooler: [0,.05,1.25],
  psu: [0,-.12,1.35],
  gpu: [0,.05,1.35],
};
function GuideArrival({ part, active, stepId, replayKey, children }: {
  part: AssemblyPart; active: boolean; stepId?: AssemblyStepId; replayKey: number; children: ReactNode;
}) {
  const group=useRef<Group>(null);
  useEffect(()=>{
    const g=group.current;
    if (!g) return;
    const p=active ? GUIDE_ENTRY[part] : [0,0,0];
    g.position.set(p[0],p[1],p[2]);
  },[active,part,stepId,replayKey]);
  useFrame((_,dt)=>{
    const g=group.current;
    if(!g || !active)return;
    const factor=Math.exp(-5*Math.min(dt,.1));
    g.position.multiplyScalar(factor);
    if(g.position.lengthSq()<.00002)g.position.set(0,0,0);
  });
  return <group ref={group}>{children}</group>;
}

function Scene({ selected, onPick, mode, isolate, panel, shroud, gpu, fit, strength, guideStep, replayKey }: {
  selected:PartId; onPick:(id:PartId)=>void; mode:Mode; isolate:boolean; panel:boolean; shroud:boolean; gpu?:Part; fit:ReturnType<typeof gpuFit>; strength:number; guideStep?:AssemblyGuideStep|null; replayKey:number;
}) {
  const exploded=mode==="exploded";
  const visual:VisualProps={selected,isolate,xray:mode==="xray",onPick};
  return <>
    {!guideStep && mode!=="airflow" &&
      <directionalLight position={[2,2,5]} intensity={2.1} color="#e0f2fe"/>}
    <ambientLight intensity={1.15}/>
    <hemisphereLight args={["#a5d8ff","#172033",1.05]}/>
    <directionalLight position={[4,8,7]} intensity={2.0} castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024}/>
    <pointLight position={[-1.3,1.5,2.0]} intensity={16} distance={8} color="#38bdf8"/>
    {mode==="exploded" || mode==="xray"
      ? <CaseOutline visual={visual} faint={mode==="exploded"}/>
      : <CaseGeometry visual={visual} panel={guideStep ? false : panel} shroud={guideStep ? false : shroud}/>}
    {(!guideStep || visibleAssemblyPart(guideStep,"motherboard",Boolean(gpu))) && 
      <GuideArrival part="motherboard" active={guideStep?.arriving==="motherboard"} stepId={guideStep?.id} replayKey={replayKey}>
        <Motherboard visual={visual} exploded={exploded} strength={strength}/>
      </GuideArrival>}
    {(!guideStep || visibleAssemblyPart(guideStep,"cooler",Boolean(gpu))) &&
      <GuideArrival part="cooler" active={guideStep?.arriving==="cooler"} stepId={guideStep?.id} replayKey={replayKey}>
        <Cooler visual={visual} exploded={exploded} strength={strength}/>
      </GuideArrival>}
    {(!guideStep || visibleAssemblyPart(guideStep,"ram",Boolean(gpu))) &&
      <GuideArrival part="ram" active={guideStep?.arriving==="ram"} stepId={guideStep?.id} replayKey={replayKey}>
        <Memory visual={visual} exploded={exploded} strength={strength}/>
      </GuideArrival>}
    {(!guideStep || visibleAssemblyPart(guideStep,"gpu",Boolean(gpu))) &&
      <GuideArrival part="gpu" active={guideStep?.arriving==="gpu"} stepId={guideStep?.id} replayKey={replayKey}>
        <GPU gpu={gpu} fit={fit} visual={visual} exploded={exploded} strength={strength}/>
      </GuideArrival>}
    {(!guideStep || visibleAssemblyPart(guideStep,"psu",Boolean(gpu))) &&
      <GuideArrival part="psu" active={guideStep?.arriving==="psu"} stepId={guideStep?.id} replayKey={replayKey}>
        <PSU visual={visual} exploded={exploded} strength={strength}/>
      </GuideArrival>}
    {!exploded && ANCHORS.frontFans.map((p,i)=><Fan key={i} id="case" position={p} rotation={[0,-Math.PI/2,0]} scale={FRONT_FAN_SCALE} visual={visual}/>)}
    {!exploded && <Fan id="case" position={ANCHORS.rearFan} rotation={[0,Math.PI/2,0]} scale={.78} visual={visual}/>}
    {mode==="exploded" && !isolate && <ExplodedGuides selected={selected} strength={strength} gpuAvailable={Boolean(gpu)}/>}
    {mode==="airflow" && !isolate && <Airflow/>}
    {mode!=="xray" && <gridHelper args={[20,20,"#475569","#1e293b"]}
      material-transparent material-depthWrite={false} material-opacity={guideStep || mode==="airflow" ? 1 : exploded ? .22 : .55}
      position={[0,exploded ? -5.35 : -2.26,0]}/>}
  </>;
}

export function VisualEnginePro({ gpu, chassis, cooler }: { gpu?: Part; chassis?: Part; cooler?: Part }) {
  const [rulerOpen, setRulerOpen] = useState(false);
  const [selected,setSelected]=useState<PartId>(gpu ? "gpu" : "motherboard");
  const [mode,setMode]=useState<Mode>("assembled");
  const [explosionStrength,setExplosionStrength]=useState(1);
  const [isolate,setIsolate]=useState(false);
  const [panel,setPanel]=useState(false);
  const [shroud,setShroud]=useState(true);
  const [guideActive,setGuideActive]=useState(false);
  const [guideIndex,setGuideIndex]=useState(0);
  const [guideReplayKey,setGuideReplayKey]=useState(0);
  const [guideChecked,setGuideChecked]=useState<Set<AssemblyStepId>>(()=>new Set());
  const hasGpu=Boolean(gpu);
  const guideSteps=useMemo(()=>assemblyGuideSteps(hasGpu),[hasGpu]);
  const currentGuideIndex=Math.min(guideIndex,guideSteps.length-1);
  const activeGuideStep=guideActive ? guideSteps[currentGuideIndex] : null;
  // If the GPU is removed from the catalog selector while guiding, reconcile
  // the focused part with the reduced, GPU-free step sequence.
  useEffect(()=>{
    if(guideActive && activeGuideStep && selected!==activeGuideStep.focus) {
      setSelected(activeGuideStep.focus);
    }
  },[guideActive,activeGuideStep?.id,hasGpu,selected]);
  const orbitRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const [view,setView] = useState<ViewRequest>({direction:[5.8,3.3,7.2]});
  const cameraView = (direction: Point3) => setView({direction});
  const overview = () => {
    setIsolate(false);
    cameraView(mode==="exploded" ? [10,6.2,17.4] : [5.8,3.3,7.2]);
  };
  const focusPart = (focus: PartId) => setView({
    direction: focus==="psu" ? [2,-2,8] : [1.2,1.6,8], focus,
  });
  const pick = (id: PartId) => {
    setSelected(id);
    if (view.focus) focusPart(id);
  };
  useEffect(()=>{
    if (!hasGpu && selected==="gpu" && !guideActive) {
      setSelected("motherboard");
      setView(previous=>({...previous,focus:undefined}));
    }
  },[hasGpu,selected,guideActive]);
  const zoom = (factor:number) => {
    const orbit = orbitRef.current;
    if (!orbit) return;
    const position = orbit.object.position;
    const offset = position.clone().sub(orbit.target);
    const distance = Math.max(orbit.minDistance,Math.min(orbit.maxDistance,offset.length()*factor));
    position.copy(orbit.target).add(offset.setLength(distance));
    orbit.update();
  };
  const switchMode = (next: Mode) => {
    setGuideActive(false);
    setMode(next);
    if (!guideActive && keepInspectionCamera(mode,next)) return;
    if (next==="exploded") cameraView([10,6.2,17.4]);
    else cameraView([5.8,3.3,7.2]);
  };
  const goToGuideStep = (index: number) => {
    const step=guideSteps[index];
    if(!step)return;
    setGuideIndex(index);
    setMode("assembled");
    setSelected(step.focus);
    setIsolate(false);
    setPanel(false);
    setShroud(false);
    if(step.focus==="psu") cameraView([4.6,-1.4,7.3]);
    else if(step.focus==="gpu") cameraView([4.8,1,7.6]);
    else cameraView([5.8,3.3,7.2]);
  };
  const startGuide = () => {
    setGuideActive(true);
    setGuideChecked(new Set());
    setGuideReplayKey(0);
    goToGuideStep(0);
  };
  const stopGuide = () => {
    setGuideActive(false);
    setMode("assembled");
    cameraView([5.8,3.3,7.2]);
  };
  const toggleGuideCheck = (id: AssemblyStepId) =>
    setGuideChecked(previous=>{
      const next=new Set(previous);
      if(next.has(id))next.delete(id); else next.add(id);
      return next;
    });
  const measurement = measureClearance("gpu", gpu, chassis);
  const length = measurement.size ?? 0;
  const limit = measurement.limit ?? 0;
  const fit = gpuFit(length, limit);
  const status = !gpu ? "Nenhuma placa de vídeo selecionada." :
    fit.clearance === null ? "Encaixe desconhecido. Faltam medidas cadastradas." :
    `GPU ${length} mm · limite ${limit} mm · ` + (fit.clearance < 0
      ? `excede em ${-fit.clearance} mm.`
      : `folga nominal de ${fit.clearance} mm.`);
  const current=PARTS[selected];
  return <section className="rounded-2xl border border-slate-700 bg-slate-950 p-5 md:p-6 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">4. Visual Engine — montagem estrutural</h2>
        <p className="text-sm text-slate-400 mt-1">Three.js: encaixes por âncoras, gabinete detalhado e controles de inspeção.</p></div>
      <span className="rounded-full border border-cyan-900 px-3 py-1 text-xs text-cyan-300">Protótipo 3D • dimensões ilustrativas</span>
    </div>
    <div className="flex flex-wrap gap-2">
      {(["assembled","exploded","xray","airflow"] as Mode[]).map(id=>
        <button key={id} type="button" onClick={()=>switchMode(id)} aria-pressed={mode===id}
          className={"rounded-lg border px-3 py-2 text-sm "+(mode===id?"border-cyan-400 bg-cyan-300/10 text-cyan-200":"border-slate-700 text-slate-300 hover:border-slate-500")}>
          {({assembled:"Montado",exploded:"Vista explodida",xray:"Raio-X",airflow:"Fluxo de ar"} as Record<Mode,string>)[id]}
        </button>)}
      {!guideActive && <button type="button" aria-expanded={rulerOpen} onClick={()=>setRulerOpen(!rulerOpen)}
        className="inline-flex items-center gap-2 rounded-lg border border-cyan-700 px-3 py-2 text-sm text-cyan-200 aria-expanded:bg-cyan-900/50">
        <Ruler size={16} aria-hidden/> Régua de folgas
      </button>}
      {!guideActive && <button type="button" onClick={startGuide}
        className="rounded-lg border border-emerald-500 bg-emerald-950/30 px-3 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-950/60">
        Iniciar montagem guiada
      </button>}
    </div>
    {!guideActive && <p className="text-sm text-sky-200" role="status">{!isolate && mode==="exploded" && selected==="case"
      ? "O contorno azul indica o gabinete. Selecione uma peça para destacar o encaixe."
      : modeDescription(mode,isolate)}</p>}
    {mode==="exploded" && <div className="flex flex-wrap items-center gap-3 text-sm">
      <label htmlFor="explosion-strength" className="font-medium text-slate-200">Separação das peças</label>
      <input id="explosion-strength" type="range" min="1" max="1.6" step="0.1" value={explosionStrength}
        onChange={e=>{
          const value=Number(e.target.value);
          setExplosionStrength(value);
        }}
        className="accent-cyan-400 w-48" aria-valuetext={Math.round(explosionStrength*100)+"%"} />
      <span className="text-cyan-200 tabular-nums">{Math.round(explosionStrength*100)}%</span>
      <button type="button" onClick={()=>cameraView([10,6.2,17.4])}
        className="rounded-md border border-slate-700 px-3 py-1.5 hover:border-cyan-400">Enquadrar peças</button>
    </div>}
    {mode==="xray" && !isolate && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
      <span className="rounded-md border border-cyan-800 px-2 py-1 text-cyan-200">{selected==="case" ? "Gabinete em destaque" : "Em destaque · "+PARTS[selected].name}</span>
      <span className="rounded-md border border-slate-700 px-2 py-1">Outras peças translúcidas</span>
      <span className="rounded-md border border-slate-700 px-2 py-1">Gabinete em contorno</span>
    </div>}
    {rulerOpen && !guideActive && <ClearanceRuler gpu={gpu} chassis={chassis} cooler={cooler}
      initialAxis={selected==="cooler" ? "cooler" : "gpu"}/>}
    <div className={guideActive ? "grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : ""}>
      {guideActive && <div className="min-w-0 lg:order-2">
        <AssemblyGuideControls steps={guideSteps} index={currentGuideIndex} checked={guideChecked}
          onIndex={goToGuideStep} onToggle={toggleGuideCheck}
          onReplay={()=>setGuideReplayKey(v=>v+1)} onClose={stopGuide}/>
      </div>}
      <div className={"relative min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0d1629] "+(guideActive?"lg:order-1":"")}>
      <div className="h-[clamp(340px,100vw,470px)] md:h-[590px]">
      <Canvas frameloop={inspectionLoop(mode,guideActive)} shadows camera={{position:[5.8,3.3,7.2],fov:40}} dpr={[1,1.6]} gl={{antialias:true}}>
        <Suspense fallback={null}>
          <Scene selected={selected} onPick={guideActive ? ()=>{} : pick} mode={mode}
            isolate={guideActive ? false : isolate} panel={panel} shroud={shroud} gpu={gpu} fit={fit}
            strength={explosionStrength} guideStep={activeGuideStep} replayKey={guideReplayKey}/>
          <OrbitControls ref={orbitRef} makeDefault enableDamping zoomSpeed={.8} maxPolarAngle={Math.PI*.90}/>
          <CameraFrame controls={orbitRef} view={view} gpuId={gpu?.id}
            strength={explosionStrength} isolated={isolate && !guideActive ? selected : undefined}/>
        </Suspense>
      </Canvas>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-slate-700 bg-slate-900/80 p-2">
        <span aria-live="polite" className="rounded-md border border-cyan-800 bg-slate-950/95 px-2 py-1 text-xs font-semibold text-cyan-200">
          {PARTS[selected].name}
        </span>
        <div className="flex shrink-0 rounded-lg border border-slate-600 bg-slate-950/95 text-slate-100">
          {([
            ["Afastar", Minus, ()=>zoom(1.25)],
            ["Aproximar", Plus, ()=>zoom(.8)],
            ["Focar peça", Focus, ()=>focusPart(selected)],
            ["Enquadrar tudo", Maximize, overview],
          ] as const).map(([label,Icon,action])=>
            <button key={label} type="button" aria-label={label} title={label} onClick={action}
              className="grid size-10 place-items-center rounded-md hover:bg-cyan-900 focus-visible:ring-2 focus-visible:ring-cyan-300">
              <Icon size={17} aria-hidden/>
            </button>)}
        </div>
      </div>
      {gpu && fit.excess > 0 && mode !== "exploded" && (!isolate || selected === "gpu") &&
        (!activeGuideStep || visibleAssemblyPart(activeGuideStep,"gpu",true)) &&
        <p className="pointer-events-none absolute top-3 left-3 rounded-lg border border-rose-400/50 bg-slate-950/95 px-3 py-2 text-sm text-rose-200">
          GPU excede o limite cadastrado em {length-limit} mm
        </p>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-400 mr-1">Câmera:</span>
      <button type="button" onClick={()=>cameraView([5.8,3.3,7.2])} className="rounded-md border border-slate-700 px-3 py-1.5 hover:border-cyan-400">Isométrica</button>
      <button type="button" onClick={()=>cameraView([1.2,1.6,8])} className="rounded-md border border-slate-700 px-3 py-1.5 hover:border-cyan-400">Lateral aberta</button>
      <button type="button" onClick={()=>cameraView([7.5,1.4,3.3])} className="rounded-md border border-slate-700 px-3 py-1.5 hover:border-cyan-400">Frontal</button>
      <button type="button" onClick={()=>cameraView([2.2,-3.8,6.2])} className="rounded-md border border-slate-700 px-3 py-1.5 hover:border-cyan-400">Parte inferior</button>
    </div>
    <div className="flex flex-wrap gap-2">
      {(["case","motherboard","gpu","cooler","ram","psu"] as PartId[]).map(id=>
        <button key={id} type="button" disabled={guideActive || (id==="gpu" && !gpu)} onClick={()=>pick(id)} aria-pressed={selected===id}
          title={guideActive ? "Durante o tutorial, selecione o passo desejado acima." : undefined}
          className={"rounded-lg border px-3 py-2 text-sm disabled:opacity-50 "+(selected===id?"border-cyan-400 bg-cyan-300/10 text-cyan-200":"border-slate-700 hover:border-slate-500")+(guideActive?" opacity-50 cursor-not-allowed":"")}>{PARTS[id].name}</button>)}
    </div>
    {!guideActive && <div className="flex flex-wrap gap-3 text-sm">
      <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={isolate} onChange={e=>setIsolate(e.target.checked)}/> Isolar peça selecionada</label>
      <label className={"inline-flex items-center gap-2 "+(mode==="xray"||mode==="exploded"?"opacity-45 cursor-not-allowed":"cursor-pointer")}
        title="Este controle só altera a visualização Montado ou Fluxo de ar">
        <input type="checkbox" checked={panel} disabled={mode==="xray"||mode==="exploded"}
          onChange={e=>setPanel(e.target.checked)}/> Painel lateral
      </label>
      <label className={"inline-flex items-center gap-2 "+(mode==="xray"||mode==="exploded"?"opacity-45 cursor-not-allowed":"cursor-pointer")}
        title="Este controle só altera a visualização Montado ou Fluxo de ar">
        <input type="checkbox" checked={shroud} disabled={mode==="xray"||mode==="exploded"}
          onChange={e=>setShroud(e.target.checked)}/> Cobertura da fonte
      </label>
    </div>}
    <div className="grid gap-4 md:grid-cols-2">
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">Componente selecionado</p>
        <h3 className="font-semibold mt-1">{current.name}{selected==="gpu"&&gpu?" — "+gpu.name:""}</h3>
        <p className="text-sm text-slate-300 mt-2">{current.description}</p>
        <p className="text-xs text-slate-400 mt-2">Montagem: {current.attachment}</p>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">Verificação dimensional</p>
        <p className="text-sm mt-2">{status}</p>
        {mode==="airflow" && <p className="text-xs text-slate-400 mt-2"><span className="text-sky-300 font-semibold">Azul: entrada frontal.</span> <span className="text-orange-300 font-semibold">Laranja: saída traseira e superior.</span> Esquema ilustrativo, sem simulação de temperatura ou pressão.</p>}
        <p className="text-xs text-amber-200 mt-2">Modelo genérico. O vermelho indica excesso nominal na montagem. Confirme as medidas reais e possíveis obstruções no gabinete.</p>
      </div>
    </div>
    <p className="text-xs text-slate-400">Arraste para girar. Use a roda, a pinça ou os botões de zoom. Selecione uma peça e use a mira para focar. Ventoinhas da GPU voltadas para baixo; fonte no compartimento inferior.</p>
  </section>;
}
