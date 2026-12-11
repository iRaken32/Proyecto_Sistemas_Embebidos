import { Activity, BatteryFull, TriangleAlert, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GaugeComponent } from 'react-gauge-component';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import mqtt from 'mqtt';

// Estructura exacta del JSON que publica tu ESP32
interface TelemetriaBMS {
  vc1: number;
  vc2: number;
  vc3: number;
  vbat: number;
  ibat: number; // en mA desde el INA219
}

interface PuntoGrafica {
  tiempo: string;
  vbat: number;
  ibat: number;
}

const BROKER_URL = 'ws://10.136.7.179:9001';
const TOPIC = 'datos';
const UMBRAL_MIN_CELDA = 3.0; // Voltaje mínimo recomendado por celda 18650
const UMBRAL_MAX_CELDA = 4.25; // Voltaje máximo seguro por celda 18650
const MAX_PUNTOS_GRAFICA = 30; // ~1 minuto de historial (1 lectura cada 2s)
const TIMEOUT_ESP32_MS = 6000; // Si pasan 6s sin datos, marca sin señal

// Estimación de SoC por voltaje en circuito abierto (OCV) para 3S 18650 (9.0V = 0%, 12.6V = 100%)
function calcularSoCEstimado(vbat: number): number {
  if (vbat <= 1.0) return 0; // Evita falsos positivos si la batería está desconectada
  const pct = ((vbat - 9.0) / (12.6 - 9.0)) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)));
}

// Calcula el porcentaje visual de la barra por celda (2.5V = 0%, 4.2V = 100%)
function calcularPorcentajeCelda(v: number): number {
  const pct = ((v - 2.5) / (4.2 - 2.5)) * 100;
  return Math.min(100, Math.max(0, pct));
}

function App() {
  const [hora, setHora] = useState('');
  const [conectadoBroker, setConectadoBroker] = useState(false);
  const [ultimoMensaje, setUltimoMensaje] = useState<number | null>(null);
  const [ahora, setAhora] = useState<number>(Date.now());

  // Lectura actual del ESP32
  const [datos, setDatos] = useState<TelemetriaBMS>({
    vc1: 0,
    vc2: 0,
    vc3: 0,
    vbat: 0,
    ibat: 0,
  });

  // Historial en memoria para la gráfica en vivo
  const [historial, setHistorial] = useState<PuntoGrafica[]>([]);

  // Reloj en barra superior + verificación periódica de timeout del ESP32
  useEffect(() => {
    const timer = setInterval(() => {
      const fecha = new Date();
      const horas = fecha.getHours().toString().padStart(2, '0');
      const minutos = fecha.getMinutes().toString().padStart(2, '0');
      const segundos = fecha.getSeconds().toString().padStart(2, '0');

      setHora(`${horas}:${minutos}:${segundos}`);
      setAhora(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Conexión MQTT por WebSockets
  useEffect(() => {
    const client = mqtt.connect(BROKER_URL);

    client.on('connect', () => {
      setConectadoBroker(true);
      client.subscribe(TOPIC);
    });

    client.on('message', (_topic, payload) => {
      try {
        const raw = JSON.parse(payload.toString());

        const nuevaLectura: TelemetriaBMS = {
          vc1: parseFloat(raw.vc1) || 0,
          vc2: parseFloat(raw.vc2) || 0,
          vc3: parseFloat(raw.vc3) || 0,
          vbat: parseFloat(raw.vbat) || 0,
          ibat: parseFloat(raw.ibat) || 0,
        };

        setDatos(nuevaLectura);
        setUltimoMensaje(Date.now());

        // Etiqueta de tiempo corta (HH:MM:SS) para el eje X
        const marcaTiempo = new Date().toLocaleTimeString('es-MX', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        setHistorial((prev) => [
          ...prev.slice(-(MAX_PUNTOS_GRAFICA - 1)),
          {
            tiempo: marcaTiempo,
            vbat: Number(nuevaLectura.vbat.toFixed(2)),
            ibat: Number(nuevaLectura.ibat.toFixed(1)),
          },
        ]);
      } catch (err) {
        console.error('Error parseando JSON MQTT:', err);
      }
    });

    client.on('close', () => setConectadoBroker(false));
    client.on('error', (err) => {
      console.error('Error MQTT:', err);
      setConectadoBroker(false);
    });

    return () => {
      client.end();
    };
  }, []);

  /*
  // Simulación anterior conservada para pruebas sin hardware
  useEffect(() => {
    const pruebaGauge = setInterval(() => {
      setVoltajePack(prev => prev + cambio.current);
      if (voltajePack <= 8 || voltajePack >= 13) {
        cambio.current = cambio.current * -1;
      }
    }, 1000)

    return () => clearInterval(pruebaGauge)
  }, [voltajePack])
  */

  // Estado de señal real del ESP32
  const esp32Activo =
    conectadoBroker &&
    ultimoMensaje !== null &&
    ahora - ultimoMensaje < TIMEOUT_ESP32_MS;

  // Cálculos derivados en tiempo real
  const celdas = [
    { id: 'C1', voltaje: datos.vc1 },
    { id: 'C2', voltaje: datos.vc2 },
    { id: 'C3', voltaje: datos.vc3 },
  ];

  const voltajes = celdas.map((c) => c.voltaje);
  const vMax = Math.max(...voltajes);
  const vMin = Math.min(...voltajes);
  const vPromedio = (datos.vc1 + datos.vc2 + datos.vc3) / 3;
  const deltaVoltaje = vMax - vMin;

  const socEstimado = calcularSoCEstimado(datos.vbat);
  const potenciaW = datos.vbat * (datos.ibat / 1000);

  // Estado operativo según la corriente medida por el INA219
  const obtenerEstadoOperativo = () => {
    if (!esp32Activo) return { texto: 'Sin datos', color: 'text-zinc-400' };
    if (Math.abs(datos.ibat) < 2) return { texto: 'En reposo', color: 'text-blue-400' };
    if (datos.ibat >= 2) return { texto: 'Descargando', color: 'text-amber-400' };
    return { texto: 'Cargando', color: 'text-green-400' };
  };
  const estadoOp = obtenerEstadoOperativo();

  // Semáforo dinámico para el desbalance entre celdas (Delta V)
  const colorDelta =
    deltaVoltaje >= 0.15
      ? 'bg-red-500/15 text-red-400 border border-red-500/30'
      : deltaVoltaje >= 0.05
      ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
      : 'bg-green-500/15 text-green-400 border border-green-500/30';

  // Alertas activas por voltaje fuera de rango
  const celdasEnAlerta = celdas.filter(
    (c) => (c.voltaje > 0 && c.voltaje < UMBRAL_MIN_CELDA) || c.voltaje > UMBRAL_MAX_CELDA
  );
  const isAlert = esp32Activo && celdasEnAlerta.length > 0;

  // Limita el valor visual del gauge a su rango [8, 13.2]
  const voltajeGauge = Math.min(13.2, Math.max(8, datos.vbat));

  return (
    <main className="grid grid-cols-[220px_1fr] h-screen">
      {/* Barra lateral */}
      <aside className="bg-[#161B21] border-r border-r-gray-800 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3 pl-5 py-4 border-b border-b-gray-800">
            <BatteryFull
              size={30}
              className="text-gray-400 [&>rect]:stroke-blue-500 [&>path]:stroke-green-500"
            />
            <div className="flex flex-col">
              <p className="text-white font-medium">BMS - PRO</p>
              <span className="text-zinc-400 text-xs">12V · 3S1P</span>
            </div>
          </div>
          {/* <span className="text-blue-500 px-2 py-4 font-bold bg-blue-500/30 block mr-3 rounded-r-md hover:bg-blue-500/40">Panel</span> */}
        </div>

        {/* Estado técnico rápido en la parte inferior del sidebar */}
        <div className="p-4 border-t border-gray-800 text-xs text-zinc-400 space-y-1">
          <p className="font-medium text-zinc-300">Telemetría MQTT</p>
          <p>Tópico: <span className="text-blue-400">{TOPIC}</span></p>
          <p>Muestras: <span className="text-zinc-200">{historial.length}/{MAX_PUNTOS_GRAFICA}</span></p>
        </div>
      </aside>

      {/* Contenido principal */}
      <section className="flex flex-col max-h-screen">
        {/* Barra superior */}
        <div className="bg-[#161B21] flex justify-between items-center py-5 border-b border-b-gray-800 px-4">
          <h1 className="text-white font-medium">
            Dashboard <span className="text-zinc-400 font-normal"> / Telemetría en vivo</span>
          </h1>
          <div className="flex items-center gap-6">
            {isAlert && (
              <div className="px-3 py-2 bg-red-500/15 rounded-md flex items-center gap-2 border border-red-500/30">
                <TriangleAlert className="text-red-500 size-4" />
                <p className="uppercase text-red-500 text-xs font-medium">
                  {celdasEnAlerta.length}{' '}
                  {celdasEnAlerta.length === 1 ? 'alerta activa' : 'alertas activas'}
                </p>
              </div>
            )}

            {/* Indicador de estado: Live / Sin señal ESP32 / Offline */}
            <div className="flex items-center gap-2.5">
              {esp32Activo ? (
                <>
                  <div className="size-3 bg-green-500 rounded-full animate-ping" />
                  <p className="text-sm font-medium text-green-500 uppercase">Live</p>
                </>
              ) : conectadoBroker ? (
                <>
                  <Activity className="size-4 text-amber-400" />
                  <p className="text-sm font-medium text-amber-400 uppercase">Esperando ESP32</p>
                </>
              ) : (
                <>
                  <WifiOff className="size-4 text-red-500" />
                  <p className="text-sm font-medium text-red-500 uppercase">Broker Offline</p>
                </>
              )}
            </div>

            <div className="text-zinc-400 text-sm font-medium w-16 text-right">{hora}</div>
          </div>
        </div>

        {/* Panel principal */}
        <div className="bg-[#0D1117] px-5 py-4 space-y-5 h-full overflow-auto">
          {isAlert && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-md px-4 py-3 flex items-center gap-3">
              <TriangleAlert className="text-red-500 size-4 shrink-0" />
              <span className="text-red-500 font-semibold">CRÍTICO:</span>
              <p className="text-white text-sm">
                Voltaje fuera de rango en{' '}
                {celdasEnAlerta.map((c) => `${c.id} (${c.voltaje.toFixed(2)}V)`).join(', ')}.
              </p>
            </div>
          )}

          {/* Fila principal: Gauge, SoC estimado y Gráfica en vivo */}
          <section className="grid grid-cols-1 xl:grid-cols-[300px_320px_1fr] gap-3">
            {/* 1. Voltaje del Pack */}
            <div className="bg-[#161B22] p-4 rounded-xl border border-gray-800 flex flex-col justify-between gap-4">
              <h3 className="text-zinc-400 font-semibold">Voltaje del Pack</h3>
              <GaugeComponent
                value={voltajeGauge}
                type="radial"
                arc={{
                  gradient: false,
                  width: 0.12,
                  padding: 0,
                  subArcs: [
                    { limit: 9.6, color: '#CF010B' },
                    { limit: 11.1, color: '#F5CD19' },
                    { limit: 12, color: '#FF6600' },
                    { limit: 12.6, color: '#00FF00' },
                    { color: '#FF0000' },
                  ],
                }}
                pointer={{ type: 'needle', color: '#dfa810', maxFps: 30 }}
                labels={{
                  valueLabel: {
                    formatTextValue: () => `${datos.vbat.toFixed(2)}V`,
                    matchColorWithArc: false,
                    style: { fontSize: '24px', fill: '#e0e0e0', fontWeight: 'bold' },
                  },
                  tickLabels: {
                    type: 'inner',
                    ticks: [
                      { value: 8 },
                      { value: 9.6 },
                      { value: 11.1 },
                      { value: 12 },
                      { value: 12.6 },
                    ],
                    defaultTickValueConfig: {
                      style: { fontSize: '11px', fill: '#aaa' },
                    },
                  },
                }}
                maxValue={13.2}
                minValue={8}
              />
              <div className="flex items-center justify-around text-white border-t border-gray-800 pt-3">
                <div>
                  <p className="text-zinc-400 text-xs text-center">Corriente</p>
                  <p className="text-center font-medium">
                    {datos.ibat.toFixed(1)} <span className="text-zinc-400 text-xs">mA</span>
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400 text-xs text-center">Potencia</p>
                  <p className="text-center font-medium">
                    {potenciaW.toFixed(2)} <span className="text-zinc-400 text-xs">W</span>
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400 text-xs text-center">Estado</p>
                  <p className={`text-center text-sm font-medium ${estadoOp.color}`}>
                    {estadoOp.texto}
                  </p>
                </div>
              </div>
            </div>

            {/* 2. SoC Estimado (por voltaje real del pack) */}
            <div className="bg-[#161B22] p-4 rounded-xl border border-gray-800 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-zinc-400 font-semibold">Carga Estimada (SoC)</h3>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30">
                    OCV 3S
                  </span>
                </div>
                <p
                  className={`text-6xl font-medium mt-3 ${
                    socEstimado > 50
                      ? 'text-green-500'
                      : socEstimado > 20
                      ? 'text-amber-400'
                      : 'text-red-500'
                  }`}
                >
                  {socEstimado}
                  <span className="text-4xl"> %</span>
                </p>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-zinc-400">Rango 9.0V – 12.6V</span>
                  <span className="text-zinc-300">{datos.vbat.toFixed(2)} V</span>
                </div>
                <div className="relative h-2.5 w-full rounded-full bg-[linear-gradient(to_right,#FF0000_0%,#E09448_40%,#F0DA18_70%,#2CF000_100%)] overflow-hidden">
                  <div
                    className="absolute inset-y-0 right-0 bg-gray-800 transition-all duration-300"
                    style={{ left: `${socEstimado}%` }}
                  />
                </div>
              </div>

              {/* Resumen real de las 3 celdas */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-[#1C2128] p-2.5 rounded-xl">
                  <p className="text-zinc-400 text-xs">Promedio / celda</p>
                  <p className="text-white font-semibold mt-0.5">
                    {vPromedio.toFixed(2)}
                    <span className="text-zinc-400 font-normal text-xs"> V</span>
                  </p>
                </div>
                <div className="bg-[#1C2128] p-2.5 rounded-xl">
                  <p className="text-zinc-400 text-xs">Desbalance (ΔV)</p>
                  <p className="text-white font-semibold mt-0.5">
                    {deltaVoltaje.toFixed(2)}
                    <span className="text-zinc-400 font-normal text-xs"> V</span>
                  </p>
                </div>
                <div className="bg-[#1C2128] p-2.5 rounded-xl">
                  <p className="text-zinc-400 text-xs">Celda máxima</p>
                  <p className="text-green-400 font-semibold mt-0.5">
                    {vMax.toFixed(2)}
                    <span className="text-zinc-400 font-normal text-xs"> V</span>
                  </p>
                </div>
                <div className="bg-[#1C2128] p-2.5 rounded-xl">
                  <p className="text-zinc-400 text-xs">Celda mínima</p>
                  <p className="text-blue-400 font-semibold mt-0.5">
                    {vMin.toFixed(2)}
                    <span className="text-zinc-400 font-normal text-xs"> V</span>
                  </p>
                </div>
              </div>
            </div>

            {/* 3. Gráfica en tiempo real: Voltaje y Corriente */}
            <div className="bg-[#161B22] p-4 rounded-xl border border-gray-800 flex flex-col gap-3 min-h-[300px]">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-zinc-400 font-semibold">
                    Voltaje y Corriente en Tiempo Real
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Últimas {MAX_PUNTOS_GRAFICA} lecturas (actualización cada 2s)
                  </p>
                </div>
              </div>

              <div className="flex-1 w-full min-h-[230px]">
                {historial.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-zinc-500 text-sm">
                    Esperando datos del ESP32 en el tópico "{TOPIC}"...
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={historial}
                      margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#262C36" />
                      <XAxis
                        dataKey="tiempo"
                        stroke="#71717A"
                        tick={{ fontSize: 11 }}
                        minTickGap={20}
                      />
                      {/* Eje izquierdo: Voltaje (V) */}
                      <YAxis
                        yAxisId="left"
                        stroke="#38BDF8"
                        tick={{ fontSize: 11 }}
                        domain={['auto', 'auto']}
                        unit="V"
                      />
                      {/* Eje derecho: Corriente (mA) */}
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        stroke="#F59E0B"
                        tick={{ fontSize: 11 }}
                        domain={['auto', 'auto']}
                        unit="mA"
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1C2128',
                          borderColor: '#374151',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                        labelStyle={{ color: '#9CA3AF' }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Line
                        yAxisId="left"
                        type="monotone"
                        dataKey="vbat"
                        name="Voltaje (V)"
                        stroke="#38BDF8"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="ibat"
                        name="Corriente (mA)"
                        stroke="#F59E0B"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </section>

          {/* Voltaje individual de las 3 celdas */}
          <section className="bg-[#161B22] p-4 rounded-xl border border-gray-800">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-zinc-400 font-medium inline">Voltaje de las celdas</h3>
                <span className="ml-3 text-sm text-zinc-500">3S · 3.0–4.2V / celda</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="size-3 bg-red-500 rounded-xs" />
                <p className="text-zinc-400 text-sm">Fuera de rango</p>
                <div className="size-3 bg-blue-500 rounded-xs" />
                <p className="text-zinc-400 text-sm">Nominal</p>
                <p className={`px-3 py-1 text-sm rounded-md font-medium ${colorDelta}`}>
                  Δ = {deltaVoltaje.toFixed(2)}V
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {celdas.map((celda) => {
                const tieneAlerta =
                  (celda.voltaje > 0 && celda.voltaje < UMBRAL_MIN_CELDA) ||
                  celda.voltaje > UMBRAL_MAX_CELDA;
                const porcentaje = calcularPorcentajeCelda(celda.voltaje);

                return (
                  <div
                    key={celda.id}
                    className={`border p-3 rounded-lg ${
                      tieneAlerta
                        ? 'bg-red-500/10 border-red-500/30'
                        : 'bg-blue-400/10 border-gray-700'
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <h4 className="text-zinc-400 font-medium">{celda.id}</h4>
                      <span className="text-xs text-zinc-500">{porcentaje.toFixed(0)}%</span>
                    </div>
                    <p
                      className={`text-2xl font-medium mt-2 mb-2 ${
                        tieneAlerta ? 'text-red-500' : 'text-white'
                      }`}
                    >
                      {celda.voltaje.toFixed(2)}
                      <span className="text-zinc-400 text-base"> V</span>
                    </p>
                    <div className="h-2 w-full bg-gray-700 rounded-full overflow-hidden">
                      <div
                        className={`h-2 rounded-full transition-all duration-300 ${
                          tieneAlerta ? 'bg-red-500' : 'bg-blue-500'
                        }`}
                        style={{ width: `${porcentaje}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-zinc-400 text-xs mt-1">
                      <span>2.5V</span>
                      <span>4.2V</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}

export default App;