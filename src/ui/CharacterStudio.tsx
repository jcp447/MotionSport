import { useState } from 'react'
import { Dices, Plus, Save, Trash2 } from 'lucide-react'
import { characterCatalog, randomAppearance } from '../characters/catalog'
import { appearance, beardOptions,browOptions,clothingOptions,eyeOptions,fields,glassesOptions,hairColors,hairOptions,
  headOptions,irisColors,kitColors,lipColors,mouthOptions,moustacheOptions,noseOptions,skinColors,trait,updateTrait,
  type Choice,type Field } from '../characters/profile'
import { saveCharacter, type CharacterDraft,type CharacterLibrary } from '../characters/library'
import type { Lang } from '../core/types'
import { CharacterPreview } from './CharacterPreview'
import { Modal } from './Modal'
import './characterStudio.css'

type Entry = readonly [key:Field,es:string,en:string,values?:readonly Choice[]|readonly string[]]
const options=(...v:Choice[])=>v
const offOn=options(['No','Off'],['Sí','On'])
const groups:readonly (readonly [string,string,readonly Entry[]])[]=[
  ['Cuerpo y ropa','Body & clothing',[
    ['body','Tipo de cuerpo','Body type',options(['Masculino','Masculine'],['Femenino','Feminine'])],
    ['height','Altura','Height'],['build','Corpulencia','Build'],['shirt','Camiseta','Shirt',kitColors],
    ['lower','Parte inferior','Lower body',kitColors],['clothes','Corte de la prenda','Sportswear',clothingOptions],
  ]],
  ['Equipación y calzado','Kit & shoes',[
    ['pants','Pantalones','Pants',options(['Ajustados','Slim'],['Holgados','Relaxed'],['Cortos','Shorts'])],
    ['trim','Contraste','Accent',kitColors],['footwear','Zapatillas','Shoes',kitColors],['sole','Suela','Sole',kitColors],
    ['accessory','Accesorio','Accessory',options(['Ninguno','None'],['Cinta','Headband'],['Visera','Visor'],['Auriculares','Headphones'])],
  ]],
  ['Cabeza y pelo','Head & hair',[
    ['head','Forma de cabeza','Head shape',headOptions],['skin','Tono de piel','Skin tone',skinColors],
    ['jaw','Mandíbula','Jaw'],['cheeks','Mejillas','Cheeks'],['hair','Peinado','Hairstyle',hairOptions],
    ['hairColor','Color de pelo','Hair colour',hairColors],['ears','Orejas','Ears',options(['Ocultas','Hidden'],['Pequeñas','Small'],['Redondas','Round'])],
  ]],
  ['Ojos y cejas','Eyes & brows',[
    ['eyes','Forma de ojos','Eye shape',eyeOptions],['eyeColor','Color de ojos','Eye colour',irisColors],
    ['eyeSize','Tamaño de ojos','Eye size'],['eyeGap','Separación de ojos','Eye spacing'],
    ['eyeY','Altura de ojos','Eye height'],['eyeTilt','Inclinación de ojos','Eye tilt'],
    ['brows','Forma de cejas','Brow shape',browOptions],['browColor','Color de cejas','Brow colour',hairColors],
    ['browWeight','Grosor de cejas','Brow thickness'],['browSize','Tamaño de cejas','Brow size'],
    ['browGap','Separación de cejas','Brow spacing'],['browY','Altura de cejas','Brow height'],['browTilt','Inclinación de cejas','Brow tilt'],
  ]],
  ['Nariz y boca','Nose & mouth',[
    ['nose','Forma de nariz','Nose shape',noseOptions],['noseSize','Tamaño de nariz','Nose size'],['noseY','Altura de nariz','Nose height'],
    ['mouth','Forma de boca','Mouth shape',mouthOptions],['mouthSize','Tamaño de boca','Mouth size'],['mouthY','Altura de boca','Mouth height'],
    ['mouthColor','Color de boca','Mouth colour',lipColors],
  ]],
  ['Detalles y accesorios','Details & accessories',[
    ['glasses','Gafas','Glasses',glassesOptions],['glassesColor','Color de montura','Frame colour',kitColors],
    ['glassesSize','Tamaño de gafas','Glasses size'],['glassesY','Altura de gafas','Glasses height'],
    ['lens','Cristales','Lenses',options(['Transparentes','Clear'],['Azules','Blue'],['Ámbar','Amber'],['Oscuros','Tinted'])],
    ['beard','Barba y patillas','Beard and sideburns',beardOptions],['moustache','Bigote','Moustache',moustacheOptions],
    ['beardColor','Color de barba','Facial hair colour',hairColors],['detailSize','Tamaño de detalles','Detail size'],
    ['detailY','Altura de detalles','Detail height'],['freckles','Pecas','Freckles',offOn],
    ['mole','Lunar','Mole',options(['No','Off'],['Derecha','Right'],['Izquierda','Left'])],
    ['wrinkles','Arrugas','Wrinkles',offOn],['makeup','Maquillaje','Makeup',options(['No','Off'],['Colorete','Blush'],['Colorete y ojos','Blush & eyes'])],
  ]],
]
export default function CharacterStudio({lang,library,current,commit,automatic,close}:{
  lang:Lang;library:CharacterLibrary;current:CharacterDraft;commit:(library:CharacterLibrary)=>boolean;
  automatic:()=>void;close:()=>void
}) {
  const t=(es:string,en:string)=>lang==='es'?es:en
  const label=t('Mi personaje','My character')
  const [key,setKey]=useState(library.selected??'')
  const [draft,setDraft]=useState(current)
  const [notice,setNotice]=useState('')
  const [confirm,setConfirm]=useState(false)
  const [catalog,setCatalog]=useState('')
  const field=(id:Field,value:number)=>setDraft(d=>({...d,character:updateTrait(d.character,id,value)}))
  function select(profileKey:string) {
    setKey(profileKey);setConfirm(false);setCatalog('');setNotice('')
    const saved=library.profiles.find(p=>p.key===profileKey)
    setDraft(saved??{...current,name:'',character:appearance()})
  }
  function save() {
    const next=saveCharacter(library,{...draft,name:draft.name.trim()||t('Mi personaje','My character')},key||undefined)
    setKey(next.selected!)
    setNotice(commit(next)?t('Guardado y seleccionado.','Saved and selected.'):
      t('Seleccionado para esta sesión. El navegador no pudo guardarlo.','Selected for this session. The browser could not save it.'))
    setConfirm(false)
  }
  function remove() {
    const profiles=library.profiles.filter(p=>p.key!==key)
    const selected=key===library.selected?null:library.selected
    commit({profiles,selected});select('')
    setNotice(t('Personaje eliminado.','Character deleted.'))
  }
  return <Modal title={label} lang={lang} close={close} wide>
    <div className="studio">
      <CharacterPreview character={draft.character} name={draft.name} lang={lang} />
      <div className="studio-controls">
        <div className="studio-library">
          <label>{t('Personajes guardados','Saved characters')}
            <select value={key} onChange={event=>select(event.target.value)}>
              <option value="">{t('Edición sin guardar','Unsaved character')}</option>
              {library.profiles.map(p=><option key={p.key} value={p.key}>{p.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={()=>select('')}><Plus size={16}/>{t('Crear otro','Create another')}</button>
        </div>
        <div className="studio-fields studio-general">
          <label>{t('Nombre del personaje','Character name')}
            <input maxLength={24} value={draft.name} onChange={event=>setDraft({...draft,name:event.target.value})} />
          </label>
          <label>{t('Mano dominante','Dominant hand')}
            <select value={draft.hand} onChange={event=>setDraft({...draft,hand:event.target.value==='left'?'left':'right'})}>
              <option value="right">{t('Derecha','Right')}</option><option value="left">{t('Izquierda','Left')}</option>
            </select>
          </label>
          <label>{t('Catálogo','Catalogue')}
            <select value={catalog} onChange={event=>{
              const id=event.target.value
              const profile=characterCatalog.find(p=>p.id===id)
              setCatalog(id);setConfirm(false)
              if(profile) {setKey('');setDraft({...draft,name:profile.name,character:profile.character})}
            }}>
              <option value="">{t('Elegir personaje','Choose character')}</option>
              {characterCatalog.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        </div>
        {groups.map(([es,en,entries])=><details key={en} className="studio-section">
          <summary>{t(es,en)}</summary>
          <div className="studio-fields">{entries.map(([key,es,en,values])=>{
            const value=trait(draft.character,key)
            const label=t(es,en)
            const [min,max]=fields[key]
            if(values && typeof values[0]==='string') return <fieldset key={key} className="studio-colors">
              <legend>{label}</legend>
              {(values as readonly string[]).map((hex,i)=><button type="button" key={hex} style={{backgroundColor:hex}}
                aria-label={label+' '+(i+1)} aria-pressed={i===value} title={label+' '+(i+1)} onClick={()=>field(key,i)}/>)}
            </fieldset>
            if(values) return <label key={key}>{label}<select value={value} onChange={e=>field(key,Number(e.target.value))}>
              {(values as readonly Choice[]).map(([es,en],index)=><option key={en} value={index}>{t(es,en)}</option>)}
            </select></label>
            return <label key={key}>{label}<output>{value}</output>
              <input type="range" min={min} max={max} value={value} onChange={event=>field(key,Number(event.target.value))}/>
            </label>
          })}</div>
        </details>)}
        <div className="studio-buttons">
          <button type="button" onClick={()=>{setDraft({...draft,character:randomAppearance()});setCatalog('');setNotice('')}}><Dices size={16}/>{t('Crear personaje aleatorio','Create random character')}</button>
          <button type="button" onClick={()=>{setDraft({...draft,character:appearance()});setCatalog('');setNotice('')}}>{t('Restablecer','Reset appearance')}</button>
          <button type="button" onClick={automatic}>{t('Jugar con un personaje del catálogo','Play with a catalogue character')}</button>
        </div>
        <div className="studio-buttons studio-save">
          <button type="button" className="btn dark" onClick={save}><Save size={16}/>{t('Guardar y usar','Save & use')}</button>
          {key&&<button type="button" onClick={()=>setConfirm(true)}><Trash2 size={16}/>{t('Eliminar','Delete')}</button>}
        </div>
        {confirm&&<div className="studio-buttons">
          <button type="button" onClick={remove}>{t('Confirmar eliminación','Confirm deletion')}</button>
          <button type="button" onClick={()=>setConfirm(false)}>{t('Cancelar','Cancel')}</button>
        </div>}
        {notice&&<p role="status">{notice}</p>}
      </div>
    </div>
  </Modal>
}
