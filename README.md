# Cancha · Gestión de torneos de voleibol

Aplicación web progresiva (PWA) para organizar torneos de voleibol bajo reglamento FIVB configurable, desde torneos rápidos de 4 equipos hasta copas de 50+ equipos con múltiples fases, sedes y canchas.

## Estructura del proyecto

- `packages/engine`: lógica pura en TypeScript sin dependencias de UI ni base de datos:
  - `ruleset.ts`: plantillas FIVB mejor de 5, clasificatorio mejor de 3, reducido a 20 pts, set único y reglas personalizadas.
  - `roundRobin.ts` y `bracket.ts`: generación de jornadas (1 o 2 vueltas) y llaves de eliminación directa con byes, siembra y 3.º lugar.
  - `matchValidation.ts` y `standings.ts`: validación FIVB por set/partido, recálculo dinámico de tablas, W.O./retiros/descalificaciones, minitablas `head_to_head` y comparación entre grupos de distinto tamaño.
  - `groupDraw.ts`: sorteo equilibrado por niveles (1–5) con separación de clubes/países y semilla reproducible.
  - `advancement.ts`, `formatAdvisor.ts`, `scheduler.ts`, `awards.ts`: clasificación encadenada (copas Oro/Plata/Bronce), asistente de duración (35/40/45 min), programación automática con detección de conflictos y Equipo Ideal FIVB.
- `apps/web`: interfaz PWA en React + Vite + TypeScript:
  - Panel de organización, asistente de creación (con duplicado y asistente de formato), gestión dual de equipos (alta manual + importación Excel/CSV + enlaces privados con QR para entrenadores), validación de edades/documentos y pagos/comprobantes.
  - Fases encadenadas, sorteo de grupos, calendario por cancha con drag & drop y desplazamiento masivo, mesa de control mobile-first con cola offline en IndexedDB y foto de planilla.
  - Tablas, llaves, ranking de premios y Equipo Ideal, exportaciones (PDF incl. planilla Nivel 1.5 pre-llenada, Excel completo, tarjeta PNG para WhatsApp), visor de auditoría y ajustes de identidad visual.
  - Portal público del entrenador (`?coach=<token>`) y Vista Pública en tiempo real (`?torneo=<slug>`, modo TV `&tv=1`).
- `supabase/migrations`:
  - `20261207000100_initial_mvp.sql`: esquema base y RLS estricto.
  - `20261208000100_team_management_and_roles.sql`: registro manual, roles y persistencia de grupos.
  - `20261209000100_complete_tournament_system.sql`: fases/copas, calendario, bloques, mesa de control (`scorer`), fotos de planilla, premios, portal del entrenador con hash de token, pagos/documentos privados, vista pública sin datos de menores y Realtime.

## Desarrollo local

Requiere Node.js 20 o posterior:

```sh
npm install
npm run dev
```

1. Copia `apps/web/.env.example` a `apps/web/.env.local` y configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
2. Aplica las 3 migraciones de `supabase/migrations/` en orden desde el SQL Editor de Supabase.
3. Ejecuta `npm test`, `npm run typecheck` y `npm run build` para verificar el motor y la aplicación.
