import type { Lang, SportId } from "./types";
export type Category = "all" | "racket" | "precision" | "team" | "combat";
export interface Sport {
  id: SportId;
  name: [string, string];
  category: Category;
  max: number;
  color: string;
  description: [string, string];
  actions: string[];
}
export const sports: Sport[] = [
  {
    id: "tennis",
    name: ["Tenis", "Tennis"],
    category: "racket",
    max: 4,
    color: "#a2c6af",
    description: [
      "Sirve, sube a la red y gana el punto.",
      "Serve, take the net and win the point.",
    ],
    actions: ["swing", "serve", "forehand", "backhand", "volley"],
  },
  {
    id: "bowling",
    name: ["Bolos", "Bowling"],
    category: "precision",
    max: 4,
    color: "#b3a5dc",
    description: [
      "Apunta a la tronera y busca el pleno.",
      "Find the pocket and chase a strike.",
    ],
    actions: ["roll"],
  },
  {
    id: "golf",
    name: ["Golf", "Golf"],
    category: "precision",
    max: 4,
    color: "#a6cfad",
    description: [
      "Lee el viento y emboca en menos golpes.",
      "Read the wind and hole out in fewer strokes.",
    ],
    actions: ["swing", "club", "address", "aimleft", "aimright", "drive", "iron", "putt"],
  },
  {
    id: "sword",
    name: ["Espadas", "Swords"],
    category: "combat",
    max: 2,
    color: "#88d6db",
    description: ["Cruza tu espada, desvía el ataque y empuja al rival fuera del círculo.", "Parry, counter and drive your rival out of the circle."],
    actions: ["slash", "chop", "diagonal", "parry", "brace"],
  },
  {
    id: "boxing",
    name: ["Boxeo", "Boxing"],
    category: "combat",
    max: 2,
    color: "#ecad94",
    description: [
      "Alterna ataques, bloqueos y esquivas.",
      "Mix punches, blocks and dodges.",
    ],
    actions: ["jab", "straight", "hook", "uppercut", "body", "lowguard", "block", "dodge", "advance", "retreat"],
  },
  {
    id: "baseball",
    name: ["Béisbol", "Baseball"],
    category: "team",
    max: 2,
    color: "#dcb985",
    description: [
      "Conecta el lanzamiento para impulsar carreras.",
      "Time your swing and bring the runners home.",
    ],
    actions: [
      "swing",
      "bunt",
      "power",
      "pitch",
    ],
  },
  {
    id: "pingpong",
    name: ["Ping-pong", "Table tennis"],
    category: "racket",
    max: 2,
    color: "#92c4ca",
    description: [
      "Cambia el efecto en cada devolución.",
      "Change the spin on each return.",
    ],
    actions: ["swing", "serve", "forehand", "backhand", "topspin", "backspin", "block", "smash", "drop"],
  },
  {
    id: "badminton",
    name: ["Bádminton", "Badminton"],
    category: "racket",
    max: 4,
    color: "#b0c9df",
    description: [
      "Lleva el volante al fondo o remata.",
      "Send the shuttle deep or hit a smash.",
    ],
    actions: ["swing", "serve", "clear", "drop", "smash"],
  },
  {
    id: "volleyball",
    name: ["Voleibol", "Volleyball"],
    category: "team",
    max: 4,
    color: "#dfbc92",
    description: [
      "Recibe, coloca y remata en equipo.",
      "Receive, set and spike together.",
    ],
    actions: ["swing","serve","receive","set","spike","jump","tip","underhand","overhand","float"],
  },
];
export const names: Record<string, [string, string]> = {
  slash: ['Corte lateral', 'Slash'], chop: ['Corte vertical', 'Chop'], diagonal: ['Diagonal', 'Diagonal'],
  parry: ['Guardia —', 'Guard —'], brace: ['Guardia |', 'Guard |'],
  all: ["Todos", "All"],
  racket: ["Raqueta", "Racket"],
  precision: ["Precisión", "Precision"],
  team: ["Equipo", "Team"],
  combat: ["Combate", "Combat"],
  swing: ["Golpear", "Swing"],
  tip:["Finta","Tip"], underhand:["Saque de abajo","Underhand serve"], overhand:["Saque por arriba","Overhand serve"],
  float:["Saque flotante","Float serve"], jump:["Saltar","Jump"],
  serve: ["Saque", "Serve"],
  forehand: ["Derecha", "Forehand"],
  backhand: ["Revés", "Backhand"],
  volley: ["Volea", "Volley"],
  roll: ["Lanzar", "Roll"],
  club: ["Cambiar palo", "Change club"],
  address:['Preparar / práctica','Arm / practice'], aimleft:['Apuntar ←','Aim ←'], aimright:['Apuntar →','Aim →'], advance:['Avanzar','Step in'], retreat:['Retroceder','Step back'], body: ['Al cuerpo','Body shot'], lowguard: ['Guardia baja','Low guard'], jab: ["Jab", "Jab"], straight: ["Directo","Cross"],
  hook: ["Gancho", "Hook"],
  uppercut: ["Uppercut", "Uppercut"],
  block: ["Bloqueo", "Block"],
  dodge: ["Esquiva", "Dodge"],
  bunt: ["Toque", "Bunt"],
  power: ["Bateo fuerte", "Power hit"],
  pitch: ["Lanzar", "Pitch"],
  curve: ["Curva", "Curve"],
  screwball: ["Curva inversa", "Screwball"],
  splitter: ["Splitter", "Splitter"],
  changeup: ["Cambio", "Changeup"],
  clear: ["Al fondo", "Clear"],
  drop: ["Dejada", "Drop"],
  smash: ["Remate", "Smash"],
  receive: ["Recepción", "Receive"],
  set: ["Colocación", "Set"],
  spike: ["Remate", "Spike"],
  drive: ["Driver", "Driver"],
  iron: ["Hierro", "Iron"],
  putt: ["Putt", "Putt"],
  fastball: ["Recta", "Fastball"],
  topspin: ["Liftado", "Topspin"],
  backspin: ["Cortado", "Backspin"],
  easy: ["Fácil", "Easy"],
  normal: ["Normal", "Normal"],
  hard: ["Difícil", "Hard"],
  quick: ["Partida rápida", "Quick play"],
  training: ["Entrenamiento", "Training"],
  tournament: ["Copa de tres deportes", "Three-sport cup"],
};
export const tr = (lang: Lang, pair: readonly [string, string]) =>
  pair[lang === "es" ? 0 : 1];
export const getSport = (id: SportId) => sports.find((s) => s.id === id)!;
export const art = (id: SportId | "hero") =>
  import.meta.env.BASE_URL + "art/" + id + ".webp";
