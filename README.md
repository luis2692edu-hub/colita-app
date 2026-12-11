# Colita app

Colita ayuda a organizar el día con filas virtuales. El MVP incluye comercios cercanos, turnos remotos o presenciales, seguimiento en vivo, reserva breve del lugar cuando llega el turno, un panel sencillo para el comercio y un planificador que considera las filas actuales.

## Ejecutar

1. Instala Node.js 20 o posterior.
2. Copia `.env.example` a `.env.local` y completa las variables del servidor.
3. Ejecuta `npm install` y `npm run dev`.

El proyecto no incluye claves. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `COLITA_MERCHANT_PIN` y `OPENAI_API_KEY` se configuran en el servidor o en Supabase Edge Functions; nunca deben tener prefijo `NEXT_PUBLIC_`. En `SUPABASE_SERVICE_ROLE_KEY` puedes poner la Secret API key actual (`sb_secret_...`); la clave permanece del lado servidor.

## Publicación

Conecta el repositorio a Vercel y configura `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `COLITA_MERCHANT_PIN` como variables de entorno del servidor. Para recomendaciones de IA, configura `OPENAI_API_KEY` como secreto de la función `colita-planner` en Supabase. La base de datos y Realtime están definidos en `supabase/migrations`.

El panel de comercio requiere un código compartido para el MVP. Antes de uso comercial, cada negocio debe tener cuenta y permisos propios, y las personas deberían vincular sus turnos a una cuenta o sesión recuperable.

El catálogo actual usa comercios de muestra con nombres ficticios y ubicaciones referenciales de Metrocentro San Salvador. Las cifras iniciales de ocupación son simuladas y se almacenan en campos separados; no representan afiliaciones, horarios confirmados ni filas reales. Los tickets creados en la app sirven para demostrar el flujo y no se notifican a esos comercios.

El planificador puede proponer turnos para los comercios disponibles. La persona revisa cuáles desea y confirma antes de crear los tickets; la creación múltiple se realiza en una sola transacción en Supabase. La apariencia de Colita se puede elegir desde el botón de perfil y queda guardada localmente en el dispositivo.

En “Mis turnos”, cada ticket muestra una barra de avance aproximado que combina el tiempo transcurrido con los cambios de posición de la fila.

Colita también admite conversación escrita y por voz desde el navegador. Las recomendaciones se generan en la Edge Function de Supabase; la voz se reconoce y reproduce con las capacidades disponibles del navegador. Su personaje tiene un tratamiento 3D animado en CSS y permite elegir color, lentes, gorro, gorro navideño, lazo o audífonos; esas preferencias se guardan en el dispositivo.
