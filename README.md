# Sistema de Monitoreo de Baterías IoT (Telemetría y Visualización)

Prototipo de monitoreo en tiempo real para un arreglo de 3 celdas de batería en serie. Un microcontrolador captura los voltajes individuales y la corriente total mediante sensores INA219, envía la telemetría en formato JSON a través de MQTT y una aplicación web en React visualiza los datos.

## Estructura del Repositorio

```text
.
├── firmware/          # Código fuente para Arduino IDE (.ino)
├── frontend/          # Aplicación web (React + TypeScript + Vite)
└── README.md          # Documentación general del proyecto
```

---

## 1. Firmware (Arduino IDE)

El microcontrolador lee 4 sensores INA219 conectados por bus I2C cada **2 segundos**, calcula la diferencia de potencial de cada celda en serie y publica los datos en un broker MQTT.

### Conexiones y Direccionamiento I2C

* **Bus I2C:** `SDA` → Pin 48 | `SCL` → Pin 47

| Sensor | Dirección I2C | Variable medida |
| :--- | :--- | :--- |
| `ina219_c1` | `0x40` | Voltaje Celda 1 (`vc1`) |
| `ina219_c2` | `0x41` | Voltaje acumulado Celda 2 (`vc2 = bus_c2 - vc1`) |
| `ina219_c3` | `0x44` | Voltaje acumulado Celda 3 (`vc3 = bus_c3 - bus_c2`) |
| `ina219_bat` | `0x45` | Voltaje total (`vbat`) y Corriente total (`ibat`) |

### Librerías Requeridas

Instala las siguientes librerías desde el Gestor de Librerías de Arduino IDE:
* `Adafruit INA219`
* `PubSubClient` (por Nick O'Leary)
* `Wire` y `WiFi` (incluidas en el paquete de la placa)

### Configuración antes de cargar

Antes de compilar y subir el archivo `.ino`, actualiza las credenciales de red y la dirección del broker en el código:
* `ssid` y `pass`: Nombre y contraseña de tu red Wi-Fi.
* `local_IP`, `gateway`, `subnet`: Configuración de IP estática acorde a tu red local.
* `mqtt_server`: Dirección IP donde corre tu broker MQTT (puerto por defecto: `1883`).

---

## 2. Protocolo de Comunicación (MQTT)

* **Tópico de publicación:** `datos`
* **Intervalo de envío:** 2000 ms (2 segundos)
* **Formato del Payload (JSON):**

```json
{
  "vc1": "2.54",
  "vc2": "3.21",
  "vc3": "3.69",
  "vbat": "9.44",
  "ibat": "123.45"
}
```
*(Voltajes en Volts `V` y corriente en miliamperios `mA`)*.

---

## 3. Frontend (React + TypeScript + Vite)

Interfaz web encargada de recibir y visualizar la telemetría de la batería.

### Requisitos Previos
* [Node.js](https://nodejs.org/) (v18 o superior)

### Instalación y Ejecución Local

1. Entra a la carpeta del frontend:
   ```bash
   cd frontend
   ```
2. Instala las dependencias:
   ```bash
   npm install
   ```
3. Inicia el servidor de desarrollo:
   ```bash
   npm run dev
   ```
