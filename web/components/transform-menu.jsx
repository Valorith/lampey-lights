import {useState} from "react";
import {DropdownMenu as Menu} from "radix-ui";
import {I} from "./ui-kit";
import {icicleDrops} from "../lib/icicle.js";

export function TransformMenu({disabled,children}){
 const [trigger,setTrigger]=useState(null);
 return <Menu.Root modal={false}>
  <Menu.Trigger asChild><button type="button" disabled={disabled} ref={setTrigger}>
   <I n="move" size={15}/>Transform<I n="up" size={12}/>
  </button></Menu.Trigger>
  <Menu.Portal container={trigger?.closest("dialog")??undefined}>
   <Menu.Content className="transformMenu" aria-label="Transform" side="top" align="start" sideOffset={6} collisionPadding={8}>
    {children}
   </Menu.Content>
  </Menu.Portal>
 </Menu.Root>
}

export function TransformAction({icon,children,onSelect,disabled}){
 return <Menu.Item onSelect={onSelect} disabled={disabled}><I n={icon} size={16}/>{children}</Menu.Item>
}

export function TransformSection({children}){
 return <Menu.Group className="transformSection">{children}</Menu.Group>
}

export function DropLengths({value,onChange}){
 return <TransformSection><Menu.Label className="transformLabel">Icicle length</Menu.Label>
  <Menu.RadioGroup value={String(value)} onValueChange={v=>onChange(Number(v))}>
   {icicleDrops.map(drop=><Menu.RadioItem key={drop} value={String(drop)}>
    <span className="transformMark"><Menu.ItemIndicator><I n="check" size={15}/></Menu.ItemIndicator></span>
    {Math.round(drop/.0254)} inches
   </Menu.RadioItem>)}
  </Menu.RadioGroup>
 </TransformSection>
}

export function SizeAndRotation({onTransform}){
 return <TransformSection>
  <TransformAction icon="expand" onSelect={()=>onTransform("scale",1.1)}>Scale up 10%</TransformAction>
  <TransformAction icon="shrink" onSelect={()=>onTransform("scale",.9)}>Scale down 10%</TransformAction>
  <TransformAction icon="undo" onSelect={()=>onTransform("rotate",-15)}>Rotate −15°</TransformAction>
  <TransformAction icon="redo" onSelect={()=>onTransform("rotate",15)}>Rotate +15°</TransformAction>
 </TransformSection>
}
