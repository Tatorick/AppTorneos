# Plan de desarrollo — App de gestión de torneos de voleibol

> Proyecto independiente · PWA (web + móvil instalable) · React + TypeScript + Supabase
> Reglamento base: FIVB · Categoría inicial: femenino · Torneos de 4 a 50+ equipos

---

## 0. Resumen ejecutivo

**Objetivo:** crear, programar y gestionar torneos de voleibol de club de forma rápida, segura y 100 % editable, desde la inscripción de equipos hasta los premios individuales, soportando desde un torneo de 4 equipos en un día hasta una copa de 50 equipos en varios días y canchas.

**Principio de diseño central:**
> Un torneo es una **secuencia de fases**. Cada fase tiene un **formato** (grupos, todos contra todos, eliminación directa) y **reglas de clasificación** que dicen a qué fase/copa pasa cada equipo según su posición. Con esta única idea se construyen: eliminación directa, grupos + playoffs y copas Oro/Plata/Bronce, sin programar casos especiales.

**Decisiones clave (ya tomadas con tus respuestas):**

| Tema | Decisión |
|---|---|
| Tamaño máximo de diseño | 64 equipos, 8 canchas, 4 días |
| Reglamento | FIVB, configurable por torneo (3 sets clasificatorios, 5 sets finales) |
| Categorías | Un torneo = una categoría (ej. Sub 16 femenino). Soporte de género masculino preparado desde el inicio |
| Estadísticas | Solo resultados por set + premios (mejor jugadora por puesto por partido y del torneo) |
| Planilla | La planilla física FIVB sigue siendo el documento oficial; la app la digitaliza con 3 niveles (ver sección 7) |
| Producto | Independiente de AppVoley, con su propio proyecto en Supabase |
| Puntos de partido | Lógica FIVB adaptada a 3 sets (2-0 = 3 · 2-1 = 2 · 1-2 = 1 · 0-2 = 0), 100 % configurable |
| Desempates | Orden FIVB, configurable por torneo |
| Sets | Normalmente a 25 sin tope; configurable a 20 u otro valor por fase o por partido; tope opcional |
| Duración de partido | 40 min por defecto en mejor de 3 (rango real 35–45), editable |
| Grupos | Se separan equipos del mismo club y se equilibran por **nivel** (fuerte/medio/débil) |
| Edades | Validación al inscribir (año de nacimiento + documento verificado) |
| Operación en cancha | Operador por cancha: sube resultado + foto de la planilla al terminar |
| Inscripción | **Dual:** digital (entrenador inscribe, paga y sube comprobante) y manual (organizador) |
| Idioma | Español, con estructura lista para inglés |
| Identidad visual | Base neutra de la app; cada torneo con su propio nombre, logo y colores |

---

## 1. Requisitos funcionales

### 1.1 Gestión del torneo
- Dashboard sencillo con lista de torneos y acción principal **Nuevo torneo**.
- Crear torneo en un modal paso a paso: datos principales → una o varias sedes y sus canchas → inscripción y pagos → revisión.
- La cantidad de canchas se define por sede y el total se calcula automáticamente.
- Plantillas de formato: *Eliminación directa*, *Todos contra todos*, *Grupos + playoffs*, *Grupos + copas Oro/Plata/Bronce*, *Personalizado*.
- Duplicar un torneo anterior como base.
- Estados del torneo: `borrador → inscripciones → programado → en juego → finalizado → archivado`.

### 1.2 Equipos y jugadoras
- **Inscripción dual** (ambas conviven y alimentan las mismas tablas):
  - **Por enlace privado, sin cuenta de entrenador:** el organizador comparte un enlace o QR. El entrenador registra el equipo, correo de contacto, plantilla y comprobante; conserva un enlace de edición limitado a ese equipo.
  - **Manual:** el organizador crea o edita cualquier inscripción, marca pagos recibidos en efectivo o por otro medio y valida documentos.
- Ventana de inscripción (fecha de apertura y cierre), cupo máximo y lista de espera.
- Máximo configurable de integrantes por equipo y torneo (12 por defecto).
- Fecha y hora límite configurable para editar plantillas; antes de ese plazo el entrenador puede añadir, retirar o reemplazar integrantes desde su enlace.
- Enlaces de entrenador con token aleatorio de alta entropía, almacenado como hash, limitado a una inscripción, revocable por el organizador y vencido al cerrar la edición. El correo se recopila como contacto, pero no crea una cuenta ni autentica el enlace; el envío de avisos por correo es opcional.
- Datos del equipo: nombre, club, ciudad, país, entrenador, delegado, contacto, logo (opcional).
- Plantilla: número de camiseta, nombre, puesto, capitana, líbero, fecha de nacimiento y documento (para validar categoría por edad).
- Estado de inscripción: `borrador → enviada → en revisión → confirmada / rechazada / lista de espera`.
- **Pagos:** el entrenador ve las instrucciones del torneo y sube comprobante desde su enlace; el archivo se guarda en almacenamiento privado. El organizador lo aprueba o rechaza con motivo. Panel de recaudación (esperado vs. recibido, por equipo).
- **Validación de edad y documentos:**
  - Cada torneo define el rango de año de nacimiento permitido (y opcionalmente una fecha de corte exacta).
  - La app marca en rojo a las jugadoras fuera de rango y bloquea la confirmación del equipo hasta que el organizador las apruebe como excepción (con nota) o las retire.
  - Adjuntos por jugadora: cédula/identificación y, si aplica, partida de nacimiento; checklist "documento verificado por [usuario] el [fecha]".
  - Alerta si el mismo documento aparece en dos equipos del mismo torneo.
  - La planilla de inscripción enviada por el club se guarda como adjunto del equipo.
- **Nivel del equipo** (solo visible para organizadores): fuerte / medio / débil (o escala 1–5), usado para equilibrar grupos (ver 3.6).
- Cabezas de serie (siembra) manual o aleatoria.

### 1.3 Formatos y sorteo
- Armado de grupos: sorteo aleatorio con cabezas de serie, o manual arrastrando equipos.
- Restricciones: **separar equipos del mismo club** (y opcionalmente del mismo país) y **equilibrar los grupos por nivel** (ver 3.6), con un indicador de equilibrio visible y ajustes manuales con recalculo en vivo.
- Soporte de grupos de tamaño desigual (ej. 50 equipos = 10 grupos de 5, o mezcla de 4 y 5).
- Fases encadenadas con reglas de clasificación por posición.
- **Asistente de formato:** el organizador indica nº de equipos, canchas, horas disponibles y partidos mínimos por equipo, y la app propone 2–3 formatos viables con el total de partidos y la duración estimada.

### 1.4 Calendario y programación
- Generación automática de partidos por fase.
- Asignación a cancha, día y hora; duración configurable por tipo de partido (por defecto **40 min** en mejor de 3, con rango 35–45 que se usa para calcular escenarios optimista/pesimista; las finales a 5 sets tienen su propio valor) y descanso mínimo por equipo.
- **Detección de conflictos en tiempo real:**
  - Equipo en dos partidos a la vez.
  - Descanso insuficiente entre partidos del mismo equipo.
  - Cancha ocupada o fuera de horario.
  - Partido de una fase programado antes de que termine la fase de la que depende.
- Edición por arrastre (drag & drop) con revalidación inmediata.
- Reprogramación masiva: "desplazar +30 min todos los partidos desde las 15:00 en cancha 2".
- Bloques de descanso (almuerzo, ceremonias) y canchas fuera de servicio.

### 1.5 Resultados
- Ingreso rápido de resultado por set con validación FIVB (ganar por 2, tope configurable, quinto/tercer set a 15).
- Casos especiales: W.O. (incomparecencia), retiro, descalificación, partido suspendido.
- Doble confirmación opcional antes de cerrar un partido.
- Corrección posterior con motivo obligatorio y recálculo automático de tablas y llaves.

### 1.6 Tablas y clasificación
- Tabla de posiciones por grupo con desempates FIVB automáticos, incluido el caso de 3 o más equipos empatados.
- Clasificación automática hacia la siguiente fase al cerrar la fase actual (con confirmación manual).
- Resolución automática de llaves ("1.º Grupo A vs 2.º Grupo B", "Ganador de semifinal 1").

### 1.7 Premios y mejores jugadoras
- Al terminar cada partido: marcar la mejor jugadora de cada puesto (armadora, punta, opuesta, central, líbero) y opcionalmente la MVP del partido.
- Acumulado del torneo: ranking de premios por puesto.
- Cierre del torneo: selección final con ayuda del ranking + votación manual del cuerpo técnico.
- "Equipo ideal" del torneo (ver sección 8).

### 1.8 Vista pública
- Página pública por torneo (enlace + código QR): calendario, resultados en vivo, tablas, llaves, premios.
- Vista por equipo ("¿cuándo y dónde juega mi equipo?").
- Optimizada para celular, carga rápida y actualización en tiempo real.

### 1.9 Exportación e impresión
- PDF: calendario general, calendario por cancha, calendario por equipo, tablas, llaves, diploma/acta final.
- **Planilla de partido pre-llenada** (ver sección 7).
- Excel/CSV de equipos, resultados y estadísticas.
- Imágenes listas para WhatsApp y redes (resultados del día, tabla, llave).

### 1.10 Seguridad y control
- Roles y permisos, historial de auditoría, bloqueo de resultados cerrados (ver sección 10).

---

## 2. Reglamento FIVB configurable

> Verifica los valores contra el reglamento oficial vigente de la FIVB antes de dejarlos como predeterminados. En el código **nada va fijo**: todo vive en un objeto de reglamento por torneo (y por tipo de fase).

### 2.1 Parámetros de un reglamento

```ts
type Ruleset = {
  name: string;                 // "FIVB Mejor de 5", "Clasificatorio Mejor de 3"
  bestOf: 1 | 3 | 5;
  pointsToWin: number;          // 25
  deciderPoints: number;        // 15 (set decisivo)
  winBy: number;                // 2
  pointCap: number | null;      // null = sin tope (FIVB)
  matchPoints: {                // sistema de puntos de clasificación
    winBy2Sets: number;         // ej. 3 en FIVB mejor de 5 (3-0 / 3-1)
    winByDecider: number;       // 2 (3-2)
    lossByDecider: number;      // 1 (2-3)
    lossStraight: number;       // 0
    walkoverWin: number;
    walkoverLoss: number;
  };
  tiebreakers: Array<
    | 'match_points' | 'matches_won' | 'set_ratio'
    | 'point_ratio' | 'head_to_head' | 'set_diff' | 'point_diff' | 'draw'
  >;
  matchDurationMin: number;     // para programación
  restBetweenMatchesMin: number;
};
```

### 2.2 Plantillas incluidas

| Plantilla | Sets | Puntos de partido | Desempates |
|---|---|---|---|
| **FIVB Mejor de 5** | 5 (25/25/25/25/15) | 3-0 y 3-1 = 3 · 3-2 = 2 · 2-3 = 1 · resto = 0 | Puntos de partido → cociente de sets → cociente de puntos → resultado directo |
| **Clasificatorio Mejor de 3** *(tu caso)* | 3 (25/25/15) | Adaptación de la lógica FIVB: 2-0 = 3 · 2-1 = 2 · 1-2 = 1 · 0-2 = 0 | Orden FIVB (igual que arriba) |
| **Clasificatorio reducido** | 3 (20/20/15) | Igual que el anterior | Orden FIVB |
| **Set único** | 1 | Victoria / derrota | Diferencia de puntos |
| **Personalizado** | Libre | Libre | Libre |

### 2.3 Casos especiales (configurables)
- **W.O.:** el equipo que no se presenta pierde por 0-2 (o 0-3) con 0-25 en cada set; no cuenta para cociente de puntos propio según reglamento del torneo.
- **Descalificación / retiro:** el equipo pierde el partido; los resultados de sus partidos anteriores se mantienen o se anulan según la opción del torneo (configurable).
- **Empate absoluto** tras todos los criterios: sorteo registrado (queda en el historial).

### 2.4 Cómo se configura (para torneos con reglas diferentes)
1. **Plantillas de la organización:** creas y guardas tus reglamentos (ej. "Clasificatorio 20 puntos", "Final Mejor de 5") y los reutilizas.
2. **Por torneo:** eliges un reglamento por defecto.
3. **Por fase:** cada fase puede usar otro (clasificatoria a 3 sets / 20 puntos, semifinales y final a 5 sets / 25 puntos).
4. **Por partido (excepción):** el organizador puede cambiar el reglamento de un partido concreto (ej. acortar sets por falta de tiempo) y queda en la auditoría.
5. **Cambios con partidos ya jugados:** si cambias el reglamento de una fase en curso, la app avisa qué tablas se recalculan y pide confirmación; los resultados de sets ya ingresados se conservan.
6. **Tope de puntos:** por defecto sin tope (FIVB); activable por reglamento (ej. tope en 30) para controlar tiempos.

---

## 3. Motor de formatos (el corazón del sistema)

### 3.1 Modelo conceptual

```
Torneo
 ├─ Reglamento(s)
 ├─ Equipos inscritos
 └─ Fases (ordenadas)
      ├─ Fase 1 · "Fase de grupos"  · tipo: grupos (todos contra todos)
      │     ├─ Grupo A … Grupo J
      │     └─ Reglas de clasificación:
      │           posición 1 de cada grupo → Fase 2 / Copa Oro
      │           posición 2 de cada grupo → Fase 2 / Copa Plata
      │           posición 3 de cada grupo → Fase 2 / Copa Bronce
      │           posición 4 de cada grupo → Fase 2 / Copa Cobre
      │           posición 5 de cada grupo → Fase 2 / Copa Consolación
      └─ Fase 2 · "Copas" · cada copa es una sub-fase con su propio formato
            ├─ Copa Oro      (grupos de 5 → semifinales y final)
            ├─ Copa Plata    (idem)
            └─ …
```

### 3.2 Tipos de fase soportados
1. **Todos contra todos (round robin)**, una o dos vueltas.
2. **Grupos** (varios round robin en paralelo).
3. **Eliminación directa** con byes, siembra y partido por el 3.er lugar opcional.
4. **Doble eliminación** (fase posterior).
5. **Suizo** (fase posterior, solo si lo necesitas).

### 3.3 Reglas de clasificación (cómo se modela "oro, plata, bronce")

Cada regla es una fila: `fase_origen · grupo (o todos) · posición → fase_destino · copa · cupo/semilla`.

Ventaja: el mismo mecanismo cubre
- "los 2 primeros de cada grupo a la copa Oro",
- "los mejores terceros" (comparación entre grupos con criterios configurables),
- "posiciones 1–4 a Oro, 5–8 a Plata" tras una tabla general única,
- cualquier variante futura que quiera tu entrenador.

**Mejores segundos/terceros entre grupos:** cuando los grupos tienen tamaños distintos (ej. algunos de 4 y otros de 5), la comparación entre grupos debe ignorar los partidos contra el último equipo del grupo más grande. El motor lo hace automáticamente con un criterio configurable.

### 3.4 Ejemplo: Copa Centenario (50 equipos)

Objetivo del profe: **mínimo 6–7 partidos por equipo, todos juegan hasta el final**.

| Etapa | Estructura | Partidos por equipo | Partidos totales |
|---|---|---|---|
| Fase 1 | 10 grupos de 5, todos contra todos | 4 | 100 |
| Fase 2 | 5 copas de 10 equipos (Oro, Plata, Bronce, Cobre, Consolación) | — | — |
| Fase 2a | Cada copa: 2 grupos de 5, todos contra todos | +4 | 100 |
| Fase 2b | Cada copa: semifinales + final + 3.er lugar | +1 o +2 | 20 |
| **Total** | | **9–10** | **220** |

Si se desea **6–7 partidos**: reemplazar la 2a por eliminación directa entre 8 equipos más byes, o hacer grupos de 4 en fase 1 + cruces, etc. El **asistente de formato** (1.3) calcula estas combinaciones y muestra el total de partidos y horas necesarias para decidir antes de inscribir.

### 3.5 Cálculo de tiempo (para el asistente)

```
duracion_total_min = Σ partidos × (duracion_partido + descanso_cancha)
horas_necesarias   = duracion_total_min / 60 / n_canchas
```
Ejemplo con la Copa Centenario (≈220 partidos), usando el rango real de 35–45 min más 5 min de cambio de equipos:

| Escenario | Min por partido | Horas de cancha | Con 6 canchas |
|---|---|---|---|
| Optimista | 35 + 5 = 40 | 147 h | ≈ 24,5 h |
| Normal | 40 + 5 = 45 | 165 h | ≈ 27,5 h |
| Pesimista | 45 + 5 = 50 | 183 h | ≈ 30,5 h |

→ unos 3 días de 9–10 h de juego. Si el tiempo aprieta, la app sugiere reducir sets a 20 puntos en la clasificatoria o poner tope de puntos, y recalcula el total. Esto se muestra **antes** de generar el calendario.

### 3.6 Equilibrio de grupos por nivel y separación de clubes

**Datos de entrada:** cada equipo inscrito tiene un **nivel** asignado por el organizador (fuerte / medio / débil, o escala 1–5). Este dato es **privado** (nunca aparece en vistas públicas). En fases posteriores puede sugerirse automáticamente desde resultados de torneos anteriores.

**Algoritmo propuesto (sorteo con bombos):**
1. Ordenar los equipos por nivel y dividirlos en **bombos** (tantos como equipos por grupo; ej. 10 grupos de 5 = 5 bombos de 10 equipos).
2. Sacar un equipo de cada bombo al azar para cada grupo (cada grupo recibe 1 equipo de cada nivel).
3. Aplicar **restricciones duras**: dos equipos del mismo club (o país, si se activa) nunca en el mismo grupo; si el sorteo choca, se intercambia con otro equipo del mismo bombo.
4. Con grupos de tamaños distintos, el grupo más pequeño no recibe equipo del bombo más débil.
5. Calcular el **índice de equilibrio** (desviación entre la suma de niveles de cada grupo) y repetir el sorteo hasta N intentos, quedándose con el más equilibrado que cumpla todas las restricciones.
6. Mostrar el resultado con: nivel por equipo, suma de nivel por grupo, avisos de restricción y botón "volver a sortear" o "intercambiar manualmente" (recalcula el índice en vivo).

**Transparencia:** el sorteo guarda la semilla aleatoria utilizada, de modo que se pueda demostrar que no fue manipulado y repetirlo si se discute.

---

## 4. Algoritmos clave

### 4.1 Todos contra todos (método del círculo)
- Para N equipos (agrega un "descanso/bye" si N es impar): N−1 jornadas, N/2 partidos por jornada.
- Garantiza que ningún equipo juegue dos veces en la misma jornada.
- Opción de segunda vuelta invirtiendo localías (solo relevante para el orden en la planilla).

### 4.2 Eliminación directa
- Tamaño de llave = siguiente potencia de 2 ≥ N; los **byes** se asignan a las mejores semillas.
- Siembra estándar (1 vs 16, 8 vs 9, 4 vs 13, …) para que los cabezas de serie se enfrenten lo más tarde posible.
- Evitar (opcional) que equipos del mismo grupo o club se crucen en primera ronda.
- Los partidos se crean con **slots simbólicos** que se resuelven cuando termina el partido de origen:

```ts
type Slot =
  | { type: 'team'; teamId: string }
  | { type: 'group_position'; groupId: string; position: number }
  | { type: 'winner_of'; matchId: string }
  | { type: 'loser_of'; matchId: string }
  | { type: 'bye' };
```

### 4.3 Tabla de posiciones y desempates

Pseudocódigo del orden (esta es la parte que **más pruebas necesita**):

```ts
function rank(teams, matches, ruleset) {
  // 1. calcular estadísticas por equipo (PJ, PG, PP, sets, puntos, puntos de partido)
  // 2. ordenar por el primer criterio
  // 3. para cada bloque de equipos empatados:
  //    - si el siguiente criterio es "head_to_head" y el bloque tiene ≥ 3 equipos:
  //        recalcular una mini-tabla SOLO con los partidos entre ellos
  //    - aplicar los criterios restantes dentro del bloque
  //    - si el bloque se rompe en sub-bloques, repetir el proceso desde el criterio
  //      que corresponda con cada sub-bloque
  // 4. si persiste el empate: marcar "requiere sorteo" y esperar decisión manual
}
```

Reglas importantes:
- Un cociente con denominador 0 se trata como "infinito" (no dividir por cero).
- El orden de criterios es el del reglamento del torneo, no una constante del código.
- Cada posición final guarda **el criterio que desempató**, para mostrarlo en la vista pública ("desempate por cociente de sets").

### 4.4 Programación de partidos
Enfoque en dos niveles para que sea confiable:
1. **Generación semiautomática:** algoritmo voraz que recorre los partidos por orden de fase/jornada y los asigna al primer hueco válido (cancha + hora) respetando descansos.
2. **Edición manual con validación:** cualquier movimiento se revalida contra las restricciones; la app **avisa** (rojo/amarillo) pero el organizador decide.

Restricciones duras (no se pueden violar sin confirmación): equipo en dos sitios a la vez, cancha ocupada, partido antes de que exista su rival.
Restricciones blandas (aviso): descanso < mínimo, un equipo con un solo partido en un día y 5 en otro, equipos con huecos muy largos.

### 4.5 Validación de sets (FIVB)
```ts
function isValidSet(
  a: number, b: number,
  target: number,          // 25 (o 15 en set decisivo)
  winBy: number,           // 2
  cap: number | null       // null = sin tope
): boolean {
  const max = Math.max(a, b);
  const min = Math.min(a, b);
  if (max < target) return false;                       // nadie llegó al objetivo
  if (cap !== null && max > cap) return false;          // supera el tope
  if (cap !== null && max === cap) return min < cap;    // con tope, gana quien lo alcanza
  if (max === target) return max - min >= winBy;        // victoria "limpia" (ej. 25-23)
  return max - min === winBy;                           // pasó del objetivo: debe ser por exactamente 2
}
```
> Este fragmento es ilustrativo; la versión final se escribe con tests exhaustivos (ej. 25-23 válido, 25-24 inválido, 26-24 válido, 27-24 inválido, 15-13 válido en set decisivo).

---

## 5. Modelo de datos (Supabase / PostgreSQL)

### 5.1 Tablas principales

```sql
-- Organización (club) y membresías
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  created_at timestamptz default now()
);

create table memberships (
  org_id uuid references organizations on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null check (role in ('owner','organizer','scorer','viewer')),
  primary key (org_id, user_id)
);

-- Reglamentos reutilizables
create table rulesets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations on delete cascade,
  name text not null,
  config jsonb not null,           -- objeto Ruleset (sección 2.1)
  is_template boolean default false
);

-- Torneos
create table tournaments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations on delete cascade,
  name text not null,
  slug text unique not null,
  category text not null,          -- 'sub13', 'sub16', 'prejuvenil', 'mayores'...
  gender text not null check (gender in ('F','M','X')),
  venue text, city text,
  start_date date, end_date date,
  status text not null default 'draft',
  default_ruleset_id uuid references rulesets,
  settings jsonb default '{}',
  created_at timestamptz default now()
);

-- Equipos y jugadoras
create table teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations on delete cascade,
  name text not null, club text, city text, country text,
  coach text, contact jsonb, logo_url text
);

create table players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references teams on delete cascade,
  full_name text not null,
  jersey_number int,
  position text check (position in ('setter','outside','opposite','middle','libero')),
  is_captain boolean default false,
  birth_date date, document_id text
);

-- Inscripción de un equipo a un torneo
create table registrations (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments on delete cascade,
  team_id uuid references teams,
  seed int,
  status text default 'pending',   -- pending | confirmed | withdrawn
  paid boolean default false,
  unique (tournament_id, team_id)
);

-- Plantilla del equipo para ese torneo (congelada por torneo)
create table registration_players (
  registration_id uuid references registrations on delete cascade,
  player_id uuid references players,
  jersey_number int,
  primary key (registration_id, player_id)
);

-- Fases, grupos y reglas de clasificación
create table phases (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments on delete cascade,
  parent_phase_id uuid references phases,   -- p.ej. Copa Oro dentro de "Copas"
  name text not null,
  kind text not null check (kind in ('round_robin','groups','single_elim','double_elim','swiss')),
  position int not null,                    -- orden dentro del torneo
  ruleset_id uuid references rulesets,
  config jsonb default '{}',
  status text default 'pending'             -- pending | active | done
);

create table groups (
  id uuid primary key default gen_random_uuid(),
  phase_id uuid references phases on delete cascade,
  name text not null, position int
);

create table group_teams (
  group_id uuid references groups on delete cascade,
  registration_id uuid references registrations,
  slot int,
  primary key (group_id, registration_id)
);

create table advancement_rules (
  id uuid primary key default gen_random_uuid(),
  from_phase_id uuid references phases on delete cascade,
  from_group_id uuid references groups,     -- null = todos los grupos
  from_position int not null,
  to_phase_id uuid references phases,
  to_seed int
);

-- Canchas y programación
create table courts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments on delete cascade,
  name text not null, position int, active boolean default true
);

create table schedule_blocks (               -- descansos, ceremonias, cancha cerrada
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments on delete cascade,
  court_id uuid references courts,
  starts_at timestamptz, ends_at timestamptz, reason text
);

-- Partidos
create table matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments on delete cascade,
  phase_id uuid references phases,
  group_id uuid references groups,
  match_number int not null,                 -- Nº de partido (como en la planilla FIVB)
  round_label text,                          -- "Jornada 2", "Semifinal 1"
  home_slot jsonb not null, away_slot jsonb not null,   -- Slot simbólico (4.2)
  home_reg_id uuid references registrations,            -- resuelto
  away_reg_id uuid references registrations,
  court_id uuid references courts,
  scheduled_at timestamptz,
  ruleset_id uuid references rulesets,
  status text default 'scheduled',           -- scheduled | live | finished | walkover | cancelled
  result_type text default 'normal',         -- normal | walkover | retired | disqualified
  winner_reg_id uuid references registrations,
  started_at timestamptz, finished_at timestamptz,
  locked boolean default false,
  unique (tournament_id, match_number)
);

create table match_sets (
  match_id uuid references matches on delete cascade,
  set_number int,
  home_points int not null, away_points int not null,
  started_at timestamptz, ended_at timestamptz,
  primary key (match_id, set_number)
);

-- Premios
create table match_awards (
  match_id uuid references matches on delete cascade,
  position text check (position in ('setter','outside','opposite','middle','libero','mvp')),
  player_id uuid references players,
  primary key (match_id, position)
);

create table tournament_awards (
  tournament_id uuid references tournaments on delete cascade,
  award text not null,                       -- 'mvp','best_setter','best_libero'...
  player_id uuid references players,
  note text,
  primary key (tournament_id, award, player_id)
);

-- Evidencia y auditoría
create table scoresheet_files (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches on delete cascade,
  storage_path text not null, uploaded_by uuid, uploaded_at timestamptz default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  tournament_id uuid, entity text, entity_id uuid,
  action text, before jsonb, after jsonb, reason text,
  user_id uuid, created_at timestamptz default now()
);
```

### 5.2 Decisiones de modelo
- **Las tablas de posiciones NO se guardan**: se calculan siempre desde los partidos (función pura del motor). Así, corregir un resultado actualiza todo sin inconsistencias.
- **Slots simbólicos** en partidos: permiten crear la llave completa antes de saber quién clasifica y resolverla automáticamente.
- **`registration_players`** congela la plantilla por torneo (un cambio de camiseta futuro no altera torneos pasados).
- **`locked`** en partidos cerrados: solo un organizador puede reabrir y queda en `audit_log`.
- **Índices:** `matches(tournament_id, scheduled_at)`, `matches(court_id, scheduled_at)`, `matches(home_reg_id)`, `matches(away_reg_id)`.

### 5.3 Seguridad por fila (RLS)
- Lectura pública solo de torneos con `status != 'draft'` y solo campos no sensibles (vistas públicas, no las tablas base). **Documento de identidad y fecha de nacimiento nunca se exponen públicamente.**
- Escritura: `organizer` y `owner` todo; `scorer` solo `match_sets`, `match_awards` y cambio de estado de sus partidos; `viewer` solo lectura.
- Toda mutación sensible pasa por funciones RPC (`security definer`) que escriben en `audit_log`.

### 5.4 Ampliaciones por inscripción digital, edades y nivel

```sql
-- Campos adicionales en torneos
alter table tournaments
  add column birth_year_min int,                -- rango de año de nacimiento permitido
  add column birth_year_max int,
  add column age_cutoff_date date,              -- opcional: corte exacto
  add column registration_opens_at timestamptz,
  add column registration_closes_at timestamptz,
  add column max_teams int,
  add column registration_fee numeric(10,2),
  add column payment_instructions text,         -- datos para transferencia/depósito
  add column allow_online_registration boolean default true,
  add column theme jsonb default '{}',          -- nombre visible, logo, colores, imagen de portada
  add column locale text default 'es';

-- Campos adicionales en inscripciones
alter table registrations
  add column source text default 'manual' check (source in ('manual','online')),
  add column strength int,                      -- nivel 1–5 (PRIVADO, solo organizadores)
  add column review_note text,
  add column submitted_at timestamptz,
  add column reviewed_by uuid, add column reviewed_at timestamptz;

-- Entrenadores/delegados con acceso a su equipo (no son miembros de la organización)
create table team_managers (
  team_id uuid references teams on delete cascade,
  user_id uuid references auth.users on delete cascade,
  primary key (team_id, user_id)
);

-- Pagos y comprobantes
create table registration_payments (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid references registrations on delete cascade,
  amount numeric(10,2) not null,
  method text,                                  -- transferencia | deposito | efectivo | otro
  reference text,                               -- nº de comprobante (detecta duplicados)
  receipt_path text,                            -- archivo en Storage privado
  status text default 'pending' check (status in ('pending','approved','rejected')),
  note text,
  reviewed_by uuid, reviewed_at timestamptz,
  created_at timestamptz default now()
);
create unique index on registration_payments (reference) where reference is not null;

-- Documentos de jugadoras (cédula, partida de nacimiento) y planilla del club
create table registration_documents (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid references registrations on delete cascade,
  player_id uuid references players,            -- null = documento del equipo (planilla de inscripción)
  kind text check (kind in ('id_card','birth_cert','roster_sheet','other')),
  storage_path text not null,
  verified boolean default false,
  verified_by uuid, verified_at timestamptz
);

-- Excepciones de edad aprobadas
create table age_exceptions (
  registration_id uuid references registrations on delete cascade,
  player_id uuid references players,
  approved_by uuid, reason text not null,
  primary key (registration_id, player_id)
);
```

**Reglas de seguridad de esta parte:**
- Un `coach` (entrenador) solo ve y edita **su** equipo y **su** inscripción, y únicamente mientras la ventana esté abierta y el estado sea `borrador`/`enviada`; después queda solo lectura.
- `strength` (nivel) y `review_note` nunca se exponen a entrenadores ni al público.
- Los archivos (documentos y comprobantes) van a un bucket **privado** de Storage con URLs firmadas de corta duración; solo organizadores y el propio entrenador del equipo acceden.
- Límites de tamaño/tipo de archivo (imágenes y PDF) y protección contra envíos masivos.

---

## 6. Arquitectura técnica

### 6.1 Stack
| Capa | Tecnología |
|---|---|
| Frontend | React 18 + Vite + TypeScript |
| Estilos / UI | Tailwind + componentes accesibles (shadcn/ui o Radix) |
| Estado de servidor | TanStack Query |
| Formularios y validación | React Hook Form + Zod |
| Drag & drop calendario | dnd-kit |
| PWA / offline | vite-plugin-pwa (Workbox) + cola de escrituras local (IndexedDB) |
| Backend | Supabase (Postgres, Auth, Realtime, Storage, RPC) |
| PDF | @react-pdf/renderer o pdf-lib |
| Excel | SheetJS |
| Idiomas | i18next desde el primer día (solo `es` por ahora; añadir `en` después sin tocar componentes) |
| Identidad por torneo | Tokens de diseño (CSS variables) alimentados por `tournaments.theme` |
| Pruebas | Vitest (unitarias del motor), Playwright (flujo completo) |
| Hosting | Vercel, Netlify o Cloudflare Pages |

### 6.2 Estructura del repositorio (monorepo ligero)

```
torneos-voley/
├─ packages/
│  └─ engine/                  # LÓGICA PURA (sin React, sin Supabase)
│     ├─ src/
│     │  ├─ ruleset.ts         # tipos y plantillas de reglamento
│     │  ├─ roundRobin.ts      # método del círculo
│     │  ├─ bracket.ts         # llaves, byes, siembra
│     │  ├─ standings.ts       # tablas y desempates FIVB
│     │  ├─ advancement.ts     # reglas de clasificación → siguiente fase
│     │  ├─ scheduler.ts       # asignación y validación de horarios
│     │  ├─ matchValidation.ts # validación de sets
│     │  ├─ formatAdvisor.ts   # asistente de formato y cálculo de tiempo
│     │  └─ awards.ts          # recuento de premios
│     └─ tests/                # casos reales (incluye simulación de 50 equipos)
├─ apps/
│  └─ web/
│     ├─ src/
│     │  ├─ features/ (tournaments, teams, draw, schedule, scoring, public, awards, export)
│     │  ├─ lib/ (supabase, offline-queue)
│     │  └─ routes/
│     └─ public/
└─ supabase/
   ├─ migrations/
   └─ seed.sql
```

> **Regla de oro:** el motor (`packages/engine`) no sabe que existe una base de datos ni una pantalla. Recibe datos, devuelve datos. Eso permite probarlo a fondo y reutilizarlo (por ejemplo, en una Edge Function para recalcular).

### 6.3 Offline y tiempo real
- **Tiempo real:** suscripción a `matches` y `match_sets` del torneo para actualizar marcadores y tablas en la vista pública.
- **Offline (importante en canchas con mal WiFi):** el módulo de resultados guarda en IndexedDB y sincroniza al recuperar conexión; cada registro lleva `client_id` y marca de tiempo para evitar duplicados y detectar conflictos (si dos personas editaron el mismo partido, se muestra aviso y se elige versión).

### 6.4 Idioma e identidad visual por torneo
- **Idioma:** todos los textos van en archivos de traducción (`es.json`) desde el inicio, nunca escritos dentro de los componentes. Formatos de fecha, hora y moneda con `Intl`. Añadir inglés a futuro es traducir un archivo.
- **Identidad por torneo ("marca blanca"):** la app tiene una base visual neutra (tipografía, espaciados, componentes). Cada torneo define en `theme`: nombre visible, logo, colores primario/secundario, imagen de portada y texto de bienvenida. La vista pública, el portal de inscripción, los PDF y las imágenes para redes usan esa identidad.
- **Logos de equipos:** opcionales; si no hay, se muestra un escudo con las iniciales y el color del equipo.
- **Contraste automático:** si un color elegido no es legible sobre fondo claro/oscuro, la app lo ajusta o avisa.

---

## 7. Planilla: del papel a lo digital

La planilla oficial FIVB que adjuntaste contiene, entre otros: datos de competición (nombre, ciudad, sede, fase/grupo, categoría, división masculino/femenino, nº de partido, fecha, hora), equipos A y B, **cuadros de los 5 sets** (alineación inicial por rotaciones I–VI, orden de saque, sustituciones, puntos corridos, tiempos fuera, hora de inicio/fin de cada set), sanciones, observaciones, cuadro de **resultados** (sets ganados, puntos por set, duraciones, ganador), líbero, oficiales (árbitros, anotador, asistente), aprobación y firmas de capitanes y entrenadores.

Replicar el 100 % de esa hoja punto por punto es costoso y solo útil en categorías profesionales. Como tus estadísticas son "solo resultados por set", propongo **tres niveles**, que se activan por torneo:

### Nivel 1 — Resultado rápido (MVP, recomendado desde el inicio)
- La planilla física **sigue siendo el documento oficial** en la mesa.
- El **operador de cada cancha**, al terminar el partido, ingresa desde su celular: puntos de cada set y hora de inicio/fin, y sube la foto de la planilla.
- Se **toma foto de la planilla** y se adjunta al partido (evidencia para reclamos).
- **Doble confirmación opcional:** otra persona (o el delegado de mesa) confirma el resultado antes de bloquearlo.
- Resultado: eliminas el doble trabajo de "papel → computadora → tabla" porque ingresar el resultado ya actualiza todo.

### Nivel 1.5 — Planilla pre-llenada para imprimir
- La app genera un PDF por partido (o por jornada) con: nombre del torneo, categoría, división, nº de partido, fase/grupo, cancha, fecha, hora y **nombres de los equipos ya escritos**, y opcionalmente la lista de jugadoras con número.
- Se imprime sobre la hoja oficial o en una versión simplificada propia. Ahorra mucho tiempo en mesa.
- Layout propio inspirado en la planilla FIVB (no se reproduce el formato oficial tal cual).

### Nivel 2 — Planilla digital intermedia (fase posterior)
- Pantalla táctil para cada set con: marcador, orden de saque inicial, tiempos fuera, sustituciones (cuenta, no alineación completa), sanciones, observaciones, firmas digitales (capitanes y árbitros).
- Cierre del partido y generación del PDF final de la planilla.

### Nivel 3 — Planilla digital completa (opcional, solo si lo necesitas)
- Rotaciones, alineaciones por set, control de saque punto a punto, validación de errores de posición, líbero, estadísticas por jugadora.
- No se recomienda para tu operación actual; se puede añadir después sin rediseñar la base (por eso `match_sets` ya admite hora de inicio/fin).

> **Recomendación firme:** empezar con Nivel 1 + 1.5. Es lo más seguro y rápido. La confiabilidad viene de la foto adjunta y la doble confirmación, no de replicar todo el papel.

### Flujo en la mesa de control
1. Antes del partido: imprimir planilla pre-llenada (opcional).
2. Durante: se usa el papel oficial.
3. Al terminar: el operador de la cancha ingresa los sets → la app valida según el reglamento de esa fase (ganar por 2, set decisivo a 15, objetivo a 20 o 25, tope si existe).
4. Se marca el partido como "finalizado"; se sube la foto de la planilla.
5. Se eligen las mejores jugadoras por puesto (sección 8).
6. Delegado confirma → partido **bloqueado** → tablas y llaves se actualizan solas.

---

## 8. Premios y mejores jugadoras

### 8.1 Por partido
Al cerrar cada partido se pueden marcar (cada una opcional):
- Mejor **armadora**
- Mejor **punta**
- Mejor **opuesta**
- Mejor **central**
- Mejor **líbero**
- **MVP del partido** (opcional)

Interfaz: lista de las jugadoras de ambos equipos (con número y puesto); un toque por categoría. La selección sale de `registration_players`, así que solo aparecen jugadoras inscritas.

### 8.2 Del torneo (acumulado)
- **Ranking automático** por puesto: cantidad de premios de partido acumulados (y desempate por partidos jugados o por votos del jurado).
- **Cierre del torneo:** pantalla donde el cuerpo técnico revisa los candidatos (top 3–5 por puesto con su conteo) y confirma el premio final. Puede elegir a alguien que no lidere el ranking (queda registrado como decisión manual).

### 8.3 Equipo ideal (estilo FIVB)
Siguiendo el estándar de torneos mundiales: **1 armadora, 2 puntas, 2 centrales, 1 opuesta, 1 líbero + MVP del torneo**. Configurable (por ejemplo, para categorías menores se pueden agregar "jugadora revelación" o "juego limpio").

---

## 9. Pantallas

### Organizador (autenticado)
1. **Panel:** torneos activos, próximos y archivados.
2. **Asistente de nuevo torneo** (6 pasos): datos → reglamento → equipos → formato (con asistente de cálculo) → canchas y horarios → revisión.
3. **Equipos e inscripciones:** bandeja de revisión (enviadas / en revisión / confirmadas / lista de espera), validación de edades y documentos, aprobación de pagos y comprobantes, nivel del equipo, alta manual, importación desde Excel.
4. **Sorteo:** grupos con arrastre, cabezas de serie, restricciones.
5. **Calendario:** vista por cancha (columnas) y por día, conflictos resaltados, arrastre.
6. **Mesa de control / Resultados:** lista de partidos del día, ingreso rápido, estados.
7. **Tablas y llaves:** posiciones, desempates explicados, llave visual interactiva.
8. **Fases y clasificación:** reglas "posición → copa", vista previa de quién clasifica a dónde, botón "cerrar fase".
9. **Premios:** por partido y del torneo.
10. **Exportar:** PDF, Excel, imágenes.
11. **Auditoría:** historial de cambios filtrable.
12. **Ajustes:** reglamentos, roles, usuarios, branding del club.

### Portal del entrenador (enlace mágico o cuenta)
- Registrar equipo, cargar jugadoras (nombre, camiseta, puesto, fecha de nacimiento) y subir cédulas y planilla del club.
- Ver en tiempo real si alguna jugadora está fuera del rango de edad.
- Ver instrucciones de pago, subir comprobante y consultar el estado (pendiente / aprobado / rechazado con motivo).
- Recibir confirmación y luego ver el calendario y los resultados de su equipo.

### Públicas
- **Inicio del torneo:** marcadores en vivo, próximos partidos, accesos rápidos.
- **Calendario**, **Tablas y llaves**, **Mi equipo** (buscador), **Premios**.
- **Modo pantalla grande (TV):** rotación automática de tablas y partidos en curso para proyectar en la sede.

### Principios de UX
- Mobile-first en mesa de control: botones grandes, mínimo de toques, modo oscuro opcional para pabellones.
- Acciones destructivas con confirmación y motivo.
- Deshacer reciente en ingreso de resultados.

---

## 10. Roles, seguridad y auditoría

| Rol | Puede |
|---|---|
| **Owner** | Todo, incluido invitar usuarios y borrar torneos |
| **Organizer** | Crear/editar torneos, equipos, sorteo, calendario, reabrir partidos |
| **Scorer (mesa)** | Ingresar resultados y premios de partidos, subir fotos |
| **Viewer** | Solo lectura interna |
| **Coach (entrenador)** | Gestiona solo su equipo e inscripción durante la ventana abierta; sube documentos y comprobantes |
| **Público** | Vista pública sin login (solo datos no sensibles) |

- **Auditoría total:** cada cambio de resultado, horario o clasificación guarda quién, cuándo, antes/después y motivo.
- **Bloqueo de partidos cerrados** y bloqueo de fases cerradas (para evitar "arreglos" accidentales).
- **Protección de datos de menores:** en categorías sub 13/sub 16 no se publican documentos ni fechas de nacimiento completas; en la vista pública se pueden mostrar solo iniciales o nombre + número, configurable.
- **Documentos de identidad y comprobantes:** almacenados en bucket privado con URLs firmadas temporales, acceso solo a organizadores y al entrenador del equipo, y opción de **borrado automático** de cédulas tras X días del cierre del torneo (configurable).
- **Nivel de los equipos:** dato interno, nunca visible para entrenadores ni público.
- **Respaldos:** copia automática diaria de Supabase y exportación manual a Excel del torneo completo.
- **Seguridad:** HTTPS, RLS en todas las tablas, límites de tasa en formularios públicos de inscripción, validación con Zod en cliente y servidor.

---

## 11. Estrategia de pruebas

El motor es lo que más riesgo tiene; se prueba antes que las pantallas.

**Pruebas unitarias obligatorias (Vitest):**
- Round robin con N par e impar, N = 3…16.
- Llaves de 4, 6, 8, 10, 16 equipos con byes y siembra correcta.
- Desempates: empate de 2, de 3 y de 4 equipos; empates que se rompen en sub-bloques; cocientes con denominador 0.
- Validación de sets (casos límite 24-24, 26-24, 15-14, tope de puntos).
- Clasificación con grupos de tamaños desiguales.
- Resolución de slots simbólicos (`winner_of`, `group_position`).
- W.O. y descalificaciones.

**Pruebas de escenario:**
- Simulación completa de **50 equipos** (la Copa Centenario) con resultados aleatorios 1 000 veces: verificar que no haya partidos duplicados, que cada equipo juegue lo esperado y que las copas se llenen correctamente.
- Reproducir un torneo real pasado y comparar tablas con las oficiales.

**Pruebas end-to-end (Playwright):** crear torneo → inscribir → sortear → programar → ingresar resultados → ver tabla pública.

**Prueba de campo:** usar la app en paralelo con el papel en un torneo pequeño (4–8 equipos) antes de usarla como sistema principal.

---

## 12. Hoja de ruta

> Estimaciones para una persona desarrollando a tiempo parcial con ayuda de IA; ajustar según tu disponibilidad.

### Fase 0 — Definición (1 semana)
- Cerrar los pendientes menores (sección 15.2) y validar el modelo de datos.
- Wireframes de las 6 pantallas clave (puede hacerse en Canva o papel).
- Crear proyecto en Supabase, repo y estructura del monorepo.
- **Entregable:** modelo de datos aprobado y wireframes.

### Fase 1 — Motor del torneo (2–3 semanas)
- `ruleset`, `roundRobin`, `bracket`, `standings`, `matchValidation` con pruebas.
- **Entregable:** el motor genera y clasifica un torneo de 8 equipos en consola con todos los desempates verificados.

### Fase 2 — MVP funcional (4–5 semanas)
- Auth, organizaciones y roles básicos.
- Crear torneo, inscribir equipos y jugadoras.
- Fase de grupos (round robin) + eliminación directa.
- Calendario básico (asignación de canchas/horas, edición manual simple).
- Ingreso de resultados por set con validación.
- Tabla de posiciones automática.
- Vista pública (solo lectura).
- **Entregable (hito 1):** se puede correr un torneo real de 4–8 equipos.

### Fase 3 — Flexibilidad total (4–6 semanas)
- Fases encadenadas y reglas de clasificación (copas Oro/Plata/Bronce).
- Reglamentos configurables y por tipo de fase (3 sets / 5 sets).
- Asistente de formato y cálculo de tiempo (escenarios 35 / 40 / 45 min).
- Sorteo con bombos: separación de clubes y equilibrio por nivel con índice de equilibrio y semilla guardada.
- Programación avanzada: detección de conflictos, drag & drop, reprogramación masiva, bloques de descanso.
- Auditoría y bloqueo de partidos.
- **Entregable (hito 2):** se simula y gestiona un torneo de 50 equipos completo.

### Fase 4 — Mesa de control y premios (3–4 semanas)
- Pantalla de mesa de control optimizada para móvil.
- Fotos de planilla adjuntas, doble confirmación.
- PDF de planilla pre-llenada.
- Premios por partido y del torneo, equipo ideal.
- Modo offline.
- **Entregable (hito 3):** torneo real usando la app como sistema principal con el papel como respaldo.

### Fase 4B — Inscripción digital y pagos (3–4 semanas)
- Portal del entrenador (enlace mágico o cuenta) y rol `coach`.
- Ventana de inscripción, cupos y lista de espera.
- Carga de jugadoras, documentos y planilla; validación automática de edad con excepciones aprobadas.
- Pagos por comprobante: subida, revisión, aprobación/rechazo, panel de recaudación.
- Bandeja de revisión del organizador; inscripción manual conviviendo con la digital.
- Notificaciones por correo (confirmación, rechazo, recordatorio de pago).
- **Entregable (hito 3B):** una categoría completa se inscribe y paga sin intercambiar planillas por WhatsApp.

### Fase 5 — Exportación y pulido (2–3 semanas)
- PDFs de calendario/tablas/llaves/diplomas, Excel, imágenes para redes.
- Modo pantalla grande, buscador "Mi equipo", QR del torneo.
- Importación masiva de equipos desde Excel.
- Pruebas de rendimiento y accesibilidad.

### Fase 6 — Extras (según necesidad)
- Planilla digital nivel 2.
- Doble eliminación y suizo.
- Historial y ranking del club entre torneos.
- Pasarela de pago en línea con confirmación automática (reemplaza la revisión manual de comprobantes).
- Traducción al inglés.
- Nivel sugerido automáticamente a partir de resultados de torneos anteriores.
- Notificaciones por WhatsApp/correo.
- Overlay de marcador para tus transmisiones de YouTube.
- Multi-categoría simultánea en un mismo evento.

**Tiempo total estimado hasta hito 3B (incluye inscripción digital):** ~18–25 semanas.

---

## 13. Criterios de aceptación (cuándo está "bien hecho")

- [ ] Un torneo de 4 equipos se crea en menos de 5 minutos.
- [ ] Un torneo de 50 equipos con copas Oro/Plata/Bronce se genera completo en menos de 30 minutos.
- [ ] Corregir un resultado de un partido anterior recalcula tablas y llaves sin intervención manual.
- [ ] Todo (equipos, grupos, horarios, resultados, clasificaciones) se puede editar con registro de auditoría.
- [ ] Ningún equipo queda programado en dos canchas a la vez sin una advertencia visible.
- [ ] Los desempates coinciden con los del reglamento configurado en al menos 30 casos de prueba.
- [ ] Se puede ingresar resultados sin internet y sincronizar después.
- [ ] La vista pública carga en menos de 3 segundos en 4G y se actualiza sola.
- [ ] Las fechas de nacimiento y documentos de jugadoras nunca aparecen en la vista pública.
- [ ] Todos los datos se pueden exportar a Excel.
- [ ] El sorteo nunca coloca dos equipos del mismo club en un grupo y muestra el índice de equilibrio por nivel.
- [ ] Una jugadora fuera del rango de edad se marca automáticamente y no se puede confirmar el equipo sin resolverlo.
- [ ] Un entrenador puede inscribirse, pagar y subir comprobante sin ayuda; el organizador puede hacer lo mismo manualmente.
- [ ] Cambiar el reglamento de una fase (ej. de 25 a 20 puntos) recalcula todo y deja registro en la auditoría.

---

## 14. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Desempates con 3+ equipos mal implementados | Alto (reclamos en el torneo) | Motor aislado con muchas pruebas; mostrar siempre el criterio de desempate |
| Calendario de 220 partidos con restricciones complejas | Medio | Generación semiautomática + edición manual con validación (no optimizador total) |
| Internet inestable en la sede | Alto | Offline-first en mesa de control + papel como respaldo |
| Cambios de último minuto (equipo que no llega, lluvia, retraso) | Medio | Reprogramación masiva, W.O., recalculo automático |
| Alcance que crece sin fin | Alto | Entregar por hitos; Nivel 1 de planilla primero; "extras" siempre en Fase 6 |
| Errores humanos al ingresar resultados | Medio | Validación FIVB, doble confirmación, foto de planilla, auditoría |
| Datos de menores expuestos | Alto (legal/ético) | RLS estricto, vistas públicas mínimas, sin documentos ni fechas completas |
| Dependencia de una sola persona (tú) | Medio | Documentación, roles, exportación de respaldo |

---

## 15. Decisiones tomadas y pendientes

### 15.1 Decisiones tomadas (incorporadas al plan)

| # | Tema | Decisión |
|---|---|---|
| 1 | Puntos de partido a 3 sets | Lógica FIVB adaptada (2-0 = 3 · 2-1 = 2 · 1-2 = 1 · 0-2 = 0), configurable por reglamento |
| 2 | Desempates | Orden FIVB, configurable |
| 3 | Tope de puntos | Sin tope por defecto; activable; objetivo del set configurable (ej. 20 en clasificatoria) por fase o partido |
| 4 | Duración de partidos | 40 min por defecto (35–45), editable; escenarios en el asistente |
| 5 | Grupos | Separar clubes (obligatorio) y equilibrar por nivel (fuerte/medio/débil) con bombos |
| 6 | Edades | Validación en inscripción con rango de año de nacimiento, documentos y excepciones aprobadas |
| 7 | Mesa/cancha | Operador por cancha sube resultado y foto de la planilla al terminar |
| 8 | Inscripción | Digital (entrenador inscribe, paga, sube comprobante) + manual siempre disponible |
| 9 | Idioma | Español ahora; i18n listo para inglés |
| 10 | Marca | Base neutra; identidad propia por torneo; logos de equipos opcionales |

### 15.2 Pendientes menores (se pueden resolver durante el desarrollo)

1. **Escala de nivel:** ¿prefieres 3 niveles (fuerte/medio/débil) o una escala 1–5 para más precisión?
2. **Separación por país:** ¿se activa solo en torneos internacionales o siempre?
3. **Rango de edad por categoría:** ¿lo defines tú torneo por torneo (año de nacimiento mínimo/máximo) o quieres una tabla fija de categorías (sub 13, sub 16, etc.) con sus años?
4. **Valor de inscripción:** ¿cobras una cuota única por equipo o hay variantes (equipo nacional vs. internacional, descuentos)?
5. **Datos bancarios del comprobante:** ¿una o varias cuentas por torneo? ¿Algún dato obligatorio del comprobante (número, fecha, banco)?
6. **Tiempo de conservación de cédulas:** ¿cuánto tiempo mantienes copias de documentos tras terminar el torneo?
7. **Notificaciones:** ¿correo es suficiente al inicio, o necesitas WhatsApp desde la primera versión?

### 15.3 Ajustes de UX definidos durante el desarrollo

- El inicio será un **dashboard sencillo**. Crear un torneo abre un modal con pasos y resumen final, en vez de dejar un formulario permanente en la pantalla principal.
- El asistente admite varias sedes; cada sede define su propio número de canchas.
- El límite de plantilla parte de 12 y se configura por torneo; también se fija una fecha límite para cambios del entrenador.
- Para evitar cuentas de entrenador, se usará un enlace/QR con token secreto revocable y con vencimiento. El organizador podrá generar y compartir el enlace; el correo se recopila como contacto, pero no sirve para iniciar sesión y los avisos son opcionales.
- La inscripción tendrá carga de comprobante privada. El organizador podrá cargar equipos manualmente desde el mismo torneo.
- El organizador calificará equipos con 1–5 estrellas. El sorteo propondrá grupos equilibrados, tratará la separación de clubes como restricción dura, mostrará cualquier caso imposible y el índice de equilibrio, y permitirá ajustes manuales antes de confirmar. La semilla se conservará.

---

## 16. Checklist operativo del día del torneo (guía de uso)

**Una semana antes**
- [ ] Equipos confirmados y plantillas cargadas.
- [ ] Sorteo realizado y publicado.
- [ ] Calendario revisado sin conflictos; publicar enlace/QR.
- [ ] Usuarios de mesa de control creados y probados.

**Un día antes**
- [ ] Imprimir planillas pre-llenadas de la primera jornada.
- [ ] Probar la app en la sede (WiFi, celulares, cargadores).
- [ ] Exportación de respaldo a Excel.

**Día del torneo**
- [ ] Mesa de control con acceso a la app y papel de respaldo.
- [ ] Resultado → foto de planilla → confirmación → premios por partido.
- [ ] Al cerrar cada fase: revisar clasificación propuesta y confirmar.
- [ ] Reprogramar con "desplazar horarios" si hay retrasos.

**Al terminar**
- [ ] Premios finales y equipo ideal.
- [ ] Exportar actas, tablas y diplomas.
- [ ] Archivar el torneo.

---

## 17. Siguiente paso inmediato

1. Respondes los pendientes menores de la sección 15.2 (puedes dejarlos para cuando se necesiten).
2. Creamos el proyecto (repo + Supabase) y las migraciones de la sección 5.
3. Programamos el motor (Fase 1) empezando por `standings.ts` y `roundRobin.ts` con sus pruebas.
4. Simulamos con datos reales de un torneo pasado para validar que las tablas coinciden.

> **Idea para empezar rápido:** pásame los resultados de un torneo anterior (aunque sea una foto o Excel) y lo usamos como primer caso de prueba del motor.
