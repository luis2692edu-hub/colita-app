"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Business = { id: string; name: string; category: string; location: string; service_minutes: number; people_waiting: number; real_people_waiting: number; demo_people_waiting: number; is_demo: boolean; is_open: boolean };
type Ticket = { id: string; business_id: string; customer_name: string; source: "remote" | "onsite"; status: "waiting" | "called" | "reserved" | "serving" | "paused"; ticket_number: number; joined_at: string; reserved_until: string | null; service_point: string | null; service_elapsed_minutes: number; serving_elsewhere: boolean };
type View = "operacion" | "pantalla";

const pointsFor = (business: Business | undefined) => Array.from({ length: business?.category === "Banco" ? 6 : 4 }, (_, index) => `${business?.category === "Banco" ? "Caja" : "Puesto"} ${index + 1}`);
const servicePointStorage = "colita-commerce-service-point";

export default function CommercePortal() {
  const [pin, setPin] = useState("");
  const [pinEntry, setPinEntry] = useState("");
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedBusiness, setSelectedBusiness] = useState("");
  const [servicePoint, setServicePoint] = useState("");
  const [view, setView] = useState<View>("operacion");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (secret: string) => {
    if (!secret) return;
    setLoading(true);
    try {
      const response = await fetch("/api/queue?panel=1", { headers: { "x-merchant-pin": secret }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No pude cargar las filas.");
      setBusinesses(data.businesses || []);
      setTickets(data.tickets || []);
      setSelectedBusiness(current => current || data.businesses?.[0]?.id || "");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pude conectar con Colita.");
      if (/código|incorrecto/i.test(cause instanceof Error ? cause.message : "")) setPin("");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!pin) return;
    void load(pin);
    const events = new EventSource("/api/realtime");
    events.onmessage = () => void load(pin);
    const timer = window.setInterval(() => void load(pin), 20000);
    return () => { events.close(); window.clearInterval(timer); };
  }, [pin, load]);

  const business = businesses.find(item => item.id === selectedBusiness) || businesses[0];
  const points = useMemo(() => pointsFor(business), [business]);
  const activeTickets = tickets.filter(ticket => ticket.business_id === business?.id);
  const waiting = activeTickets.filter(ticket => ticket.status === "waiting");
  const waitingElsewhere = waiting.filter(ticket => ticket.serving_elsewhere);
  const called = activeTickets.filter(ticket => ticket.status === "called" || ticket.status === "reserved");
  const serving = activeTickets.filter(ticket => ticket.status === "serving");
  const protectedTickets = activeTickets.filter(ticket => ticket.status === "paused");
  const stationCall = called.find(ticket => ticket.status === "called" && ticket.service_point === servicePoint) || called.find(ticket => ticket.status === "reserved");
  const stationServing = serving.find(ticket => ticket.service_point === servicePoint);
  const joinUrl = typeof window !== "undefined" && business ? `${window.location.origin}/?comercio=${encodeURIComponent(business.id)}` : "";
  const qrUrl = joinUrl ? `https://quickchart.io/qr?text=${encodeURIComponent(joinUrl)}&size=280&dark=234339&light=ffffff` : "";

  useEffect(() => {
    const saved = sessionStorage.getItem(servicePointStorage);
    if (saved) setServicePoint(saved);
  }, []);
  useEffect(() => {
    if (points.length && !points.includes(servicePoint)) setServicePoint(points[0]);
  }, [points, servicePoint]);

  async function merchantAction(action: "call_next" | "start" | "finish", ticketId?: string) {
    if (!business || !servicePoint || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, business_id: business.id, ticket_id: ticketId, service_point: servicePoint, merchant_pin: pin }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo actualizar este puesto.");
      setNotice(action === "call_next" ? data.ticket ? `Turno #${data.ticket.ticket_number} llamado en ${servicePoint}.` : "No hay más turnos disponibles." : action === "start" ? `Atención iniciada en ${servicePoint}.` : `Operación finalizada en ${servicePoint}.`);
      await load(pin);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo actualizar el turno.");
    } finally {
      setBusy(false);
    }
  }

  function changePoint(point: string) {
    setServicePoint(point);
    sessionStorage.setItem(servicePointStorage, point);
  }

  const ticketCard = (ticket: Ticket, label?: string) => <article className="commerce-person" key={ticket.id}>
    <span className="commerce-ticket-no">#{ticket.ticket_number}</span>
    <div className="commerce-person-copy"><strong>{ticket.customer_name}</strong><span>{label || (ticket.source === "onsite" ? "Llegó presencialmente" : "Se unió desde la app")}</span></div>
    {ticket.status === "serving" && <span className="commerce-elapsed">{ticket.service_elapsed_minutes} min</span>}
  </article>;

  return <main className="commerce-shell">
    <header className="commerce-topbar"><a className="brand" href="/"><span className="brand-mark">c<span>·</span></span><span>colita</span></a><a className="commerce-customer-link" href="/">Ir a la app de clientes ↗</a></header>
    {!pin ? <section className="commerce-login"><span className="commerce-mark">C</span><p className="eyebrow">ACCESO PARA COMERCIOS</p><h1>Administra tus filas</h1><p>Abre la operación de tu local, coordina cajas y muestra los turnos en pantalla.</p><form onSubmit={event => { event.preventDefault(); setError(""); setPin(pinEntry); }}><label>Código del comercio<input type="password" inputMode="numeric" autoComplete="current-password" maxLength={32} value={pinEntry} onChange={event => setPinEntry(event.target.value)} placeholder="Ingresa tu código" /></label><button className="primary" disabled={pinEntry.trim().length < 4}>Entrar al portal</button></form>{error && <div className="commerce-error">{error}</div>}<small>Usa el código privado que te compartió el administrador de Colita.</small></section> : <>
      <section className="commerce-heading"><div><p className="eyebrow">PORTAL DE COMERCIO</p><h1>Tu fila, en vivo</h1><p>Controla cada caja y sigue las operaciones de principio a fin.</p></div><div className="commerce-header-actions"><select value={selectedBusiness} onChange={event => setSelectedBusiness(event.target.value)} aria-label="Seleccionar comercio">{businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className="commerce-logout" onClick={() => { setPin(""); setPinEntry(""); }}>Salir</button></div></section>
      {business && <div className="commerce-local-line"><span className="live-dot"/>{business.is_open ? "Abierto ahora" : "Cerrado"}<span>·</span>{business.location}</div>}
      <nav className="commerce-tabs" aria-label="Vistas de comercio"><button className={view === "operacion" ? "active" : ""} onClick={() => setView("operacion")}>Operación</button><button className={view === "pantalla" ? "active" : ""} onClick={() => setView("pantalla")}>Pantalla de turnos</button></nav>
      {error && <div className="commerce-error" role="alert">{error}</div>}{notice && <div className="commerce-notice" role="status">{notice}</div>}
      {loading && !businesses.length ? <div className="commerce-empty">Cargando los turnos del comercio…</div> : business && view === "operacion" ? <>
        <section className="commerce-stats"><article><strong>{waiting.length}</strong><span>En cola</span></article><article><strong>{serving.length}</strong><span>En atención</span></article><article><strong>{called.filter(ticket => ticket.status === "called").length}</strong><span>Llamados</span></article><article><strong>{waitingElsewhere.length + protectedTickets.length}</strong><span>Siguen en otra atención</span></article></section>
        <section className="commerce-operator-grid">
          <article className="commerce-panel station-panel"><div className="commerce-panel-heading"><div><p className="eyebrow">PUESTO DE ATENCIÓN</p><h2>Operar una caja</h2></div><span className="live-indicator">● En vivo</span></div><label className="commerce-select-label">Mi caja o puesto<select value={servicePoint} onChange={event => changePoint(event.target.value)}>{points.map(point => <option key={point}>{point}</option>)}</select></label>
            {stationServing ? <div className="station-now serving"><span>ATENDIENDO AHORA · {servicePoint}</span><b>Turno #{stationServing.ticket_number}</b><strong>{stationServing.customer_name}</strong><small>Servicio iniciado hace {stationServing.service_elapsed_minutes} min</small><button className="commerce-finish" disabled={busy} onClick={() => void merchantAction("finish", stationServing.id)}>{busy ? "Actualizando…" : "Finalizar operación"}</button></div> : stationCall ? <div className="station-now called"><span>{stationCall.status === "reserved" ? "TURNO PROTEGIDO · LISTO PARA RETOMAR" : `TURNO LLAMADO · ${servicePoint}`}</span><b>Turno #{stationCall.ticket_number}</b><strong>{stationCall.customer_name}</strong><small>{stationCall.status === "reserved" ? "La persona terminó su operación en otro comercio." : "Esperando que comience la atención"}</small><button className="primary" disabled={busy} onClick={() => void merchantAction("start", stationCall.id)}>{busy ? "Actualizando…" : "Iniciar servicio"}</button></div> : <div className="station-idle"><span className="station-icon">{business.category === "Banco" ? "🏦" : "🎟️"}</span><b>{servicePoint} está libre</b><p>Llama al siguiente turno disponible para este puesto.</p><button className="primary" disabled={busy || waiting.length === 0} onClick={() => void merchantAction("call_next")}>{busy ? "Llamando…" : waiting.length ? "Llamar al siguiente" : "No hay personas en cola"}</button></div>}
          </article>
          <article className="commerce-panel display-side-card"><div className="commerce-panel-heading"><div><p className="eyebrow">ACCESO PRESENCIAL</p><h2>QR para unirse</h2></div><span>📱</span></div>{qrUrl ? <img className="commerce-qr" src={qrUrl} alt={`Código QR para unirse presencialmente a la fila de ${business.name}`} width="160" height="160" /> : <div className="commerce-qr-placeholder"/>}<p>Quien escanee el código abre esta fila y queda marcado como visita presencial.</p><button className="secondary-commerce-button" onClick={() => setView("pantalla")}>Abrir pantalla pública</button></article>
        </section>
        <section className="commerce-panel commerce-queue-panel"><div className="commerce-panel-heading"><div><p className="eyebrow">COLA DEL COMERCIO</p><h2>Personas y turnos</h2></div><span className="commerce-total">{activeTickets.length} activos</span></div>
          <div className="commerce-queue-columns"><div><div className="commerce-section-heading"><h3>En atención</h3><b>{serving.length}</b></div>{serving.length ? serving.map(ticket => ticketCard(ticket, `${ticket.service_point || "Puesto"} · ${ticket.service_elapsed_minutes} min en servicio`)) : <p className="commerce-empty-inline">Todavía no hay operaciones en curso.</p>}</div><div><div className="commerce-section-heading"><h3>Llamados y puestos protegidos</h3><b>{called.length}</b></div>{called.length ? called.map(ticket => ticketCard(ticket, ticket.status === "reserved" ? "Puesto reservado · cliente terminó otra operación" : `${ticket.service_point || "Puesto"} · acercarse para iniciar`)) : <p className="commerce-empty-inline">No hay turnos llamados.</p>}</div><div><div className="commerce-section-heading"><h3>En cola</h3><b>{waiting.length}</b></div>{waiting.length ? waiting.map(ticket => ticketCard(ticket, ticket.serving_elsewhere ? "Su atención sigue en otro comercio; la fila avanza" : ticket.source === "onsite" ? "Presencial" : "Remoto")) : <p className="commerce-empty-inline">La cola está vacía.</p>}</div>{protectedTickets.length > 0 && <div><div className="commerce-section-heading"><h3>Puesto protegido · sigue en otra atención</h3><b>{protectedTickets.length}</b></div>{protectedTickets.map(ticket => ticketCard(ticket, "En atención en otro comercio; espera protegida"))}</div>}</div>
          {business.is_demo && <p className="commerce-demo-note">Comercio de muestra: la ocupación simulada es solo visual y no representa tickets recibidos por el local.</p>}
        </section>
      </> : business ? <section className="public-display">
        <header><div><p className="eyebrow">COLITA · TURNOS EN VIVO</p><h2>{business.name}</h2><p>{business.location}</p></div><div className="display-waiting-total"><strong>{waiting.length}</strong><span>personas en cola</span></div></header>
        <section className="display-stats"><div><b>{serving.length}</b><span>En atención</span></div><div><b>{called.length}</b><span>Llamados</span></div><div><b>{protectedTickets.length}</b><span>En espera protegida</span></div></section>
        <section className="display-points"><h3>Cajas y puestos</h3><div>{points.map(point => { const inService = serving.find(ticket => ticket.service_point === point); const waitingForPoint = called.find(ticket => ticket.service_point === point && ticket.status === "called"); const active = inService || waitingForPoint; return <article className={`display-point ${inService ? "is-serving" : waitingForPoint ? "is-called" : ""}`} key={point}><span>{point}</span>{active ? <><b>#{active.ticket_number}</b><strong>{active.customer_name}</strong><small>{inService ? `En atención · ${inService.service_elapsed_minutes} min` : "Acercarse al puesto"}</small></> : <em>Disponible</em>}</article>; })}</div></section>
        {called.length > 0 && <section className="display-called"><h3>Turnos llamados, listos para pasar</h3>{called.filter(ticket => ticket.status === "called").map(ticket => <div key={ticket.id}><b>#{ticket.ticket_number}</b><strong>{ticket.customer_name}</strong><span>{ticket.service_point}</span></div>)}</section>}
        <footer><div className="display-qr-block"><img src={qrUrl} alt="Código QR para entrar a la fila presencial" width="108" height="108"/><span><b>¿Estás en el local?</b><small>Escanea el código para unirte a la fila desde tu celular.</small></span></div><span className="display-live">● Actualización en vivo</span></footer>
        {business.is_demo && <p className="commerce-demo-note">Datos simulados de demostración.</p>}
      </section> : <div className="commerce-empty">No hay comercios para administrar con este acceso.</div>}
    </>}
    <footer className="commerce-footer">Colita · Gestión de filas en tiempo real</footer>
  </main>;
}
