# Cancha · Gestión de torneos de voleibol

Aplicación web progresiva para organizar torneos de voleibol. La lógica del torneo vive en `packages/engine` como TypeScript independiente de la interfaz y del backend.

## Estructura actual

- `apps/web`: acceso por correo, dashboard por organización, asistente de torneo por pasos, gestión de equipos/plantillas, calificación de nivel y propuesta de grupos.
- `packages/engine`: reglamentos tipados, round-robin, tablas con desempates configurables, llaves de eliminación directa, byes, validación de resultados y sorteo equilibrado de grupos.
- `supabase/migrations`: esquema base, restricciones entre torneos y políticas de acceso por organización; la segunda migración añade operaciones seguras para equipos, roles y persistencia del sorteo.
- `plan-app-torneos-voleibol.md`: definición funcional de referencia.

## Desarrollo local

Requiere Node.js 20 o posterior. Instala dependencias en la raíz y levanta la interfaz:

```sh
npm install
npm run dev
```

Para conectar una instancia, copia `apps/web/.env.example` a `apps/web/.env.local` y configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con los valores públicos del proyecto. Nunca uses `service_role` en el navegador.

Comprueba el acceso a las columnas principales de las tablas configuradas con `npm run check:supabase`. El chequeo usa solo solicitudes GET y no muestra la clave.

El esquema base está aplicado en el proyecto remoto. Para habilitar la inscripción manual, roles de organización y guardar grupos, ejecuta `supabase/migrations/20261208000100_team_management_and_roles.sql` desde el SQL Editor de Supabase. La app muestra un error claro si el proyecto remoto aún no tiene las funciones RPC de esta migración.

El asistente guarda varias sedes y su cantidad de canchas en `tournaments.settings`, junto con cupos, máximo editable de jugadores, fechas y las instrucciones de pago. En esta etapa, esas instrucciones son informativas: el portal público para entrenadores, los enlaces revocables para editar sin cuenta y la carga privada de comprobantes todavía deben implementarse antes de abrir inscripciones externas.

La pestaña de grupos propone una distribución reproducible usando la calificación de 1 a 5 del organizador e intenta separar equipos del mismo club. El organizador puede corregirla antes de guardarla. La base valida que todos los equipos confirmados aparezcan una vez y que no se repitan clubes dentro de un grupo. La seguridad del enlace público de entrenador se implementará con un token aleatorio de alta entropía, guardando solo su hash y limitando su vigencia a la fecha de cierre de plantillas; el enlace podrá revocarse y también servirá como QR.

## Contrato actual del motor

`calculateStandings` recibe equipos, resultados finalizados y un reglamento. Los resultados normales deben incluir todos los sets y un marcador válido. Los W.O. indican el equipo ganador y no afectan cocientes de sets o puntos. La tabla se recalcula desde esos resultados; no mantiene estado persistido.

El sistema conserva posiciones empatadas cuando los criterios configurados no separan a los equipos. `head_to_head` crea una minitabla con los partidos disputados entre los equipos aún empatados.

`singleElimination` genera todas las rondas hasta la final, distribuye semillas y byes, y deja los cruces futuros como referencias al ganador de cada partido. `resolveMatchParticipants` resuelve esas referencias al registrar resultados. El partido por el tercer lugar se puede incluir como opción.

La primera persona que se registra no obtiene permisos globales: al crear una organización recibe el rol `owner` en esa organización. El owner puede asignar roles a cuentas con correo ya confirmado; cada rol queda limitado a su organización.

## Seguridad de datos

Las tablas base no tienen lectura anónima. Los rosters (incluyendo fecha de nacimiento) solo los pueden leer owner y organizer. Una capa de RPC pública y limitada deberá exponer calendario y resultados antes de publicar torneos.
