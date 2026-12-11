// Configuracion I2C
#include <Wire.h> // SDA - 48, SCL - 47
#include <Adafruit_INA219.h>

Adafruit_INA219 ina219_c1(0x40); // Sensor celda 1 (por eso c1). Mide voltaje.
Adafruit_INA219 ina219_c2(0x41); // Sensor celda 2. Mide voltaje.
Adafruit_INA219 ina219_c3(0x44); // Sensor celda 3. Mide voltaje
Adafruit_INA219 ina219_bat(0x45); // Sensor de toda la bateria (las 3 celdas en serie). Mide voltaje y corriente.

// Configuracion WiFi y MQTT
#include <WiFi.h>
#include <PubSubClient.h>

const char* ssid = "S24+"; //Nombre de la Red
const char* pass = "123abcde"; //constraseña  

const char* topic_envio = "datos";
const char* mqtt_server = "10.136.7.179"; // Verificar la direccion del broker porque esta se configuro con mi red
const uint16_t port = 1883; // El puerto no cambia a menos que se configure diferente en el broker
char datos[150];

unsigned long tiempoAnterior = 0;
const unsigned int intervalo = 2000; // Cada dos segundos (2000mS) envia datos al broker

IPAddress local_IP(10, 136, 7, 221);
IPAddress gateway(10, 136, 7, 80);
IPAddress subnet(255, 255, 255, 0);
IPAddress primaryDNS(8, 8, 8, 8);

WiFiClient esp32Client;
PubSubClient mqttClient(esp32Client);

// Funcion para inicializar WiFi
void wifiInit() {
  if (!WiFi.config(local_IP, gateway, subnet, primaryDNS)) {
    Serial.println("Fallo en la configuración de la IP estática");
    return;
  }

  Serial.print("Conectandose a: ");
  Serial.println(ssid);

  WiFi.begin(ssid, pass);

  while (WiFi.status() != WL_CONNECTED) {
    Serial.print(".");
    delay(500);
  }

  Serial.println("");
  Serial.println("Conectado a WiFi");
  Serial.print("Direccion IP: "); Serial.println(WiFi.localIP());
}

/*
void callback(char* topic, byte* payload, unsigned int length) {
  Serial.print("Mensaje recibido: [");
  Serial.print(topic);
  Serial.print("]: ");

  payload[length] = "\0";

  // int result = 0;
  // result = atoi(payload);

  resultS = "";
  for (int i = 0; i < length; i++) {
    resultS = resultS + (char)payload[i];
  }
  Serial.println();
}
*/

// Funcion para inicializar MQTT
void mqttInit() {
  Serial.print("conectandose al broker con IP: ");
  Serial.print(mqtt_server);
  Serial.print("\n");

  mqttClient.setServer(mqtt_server, port);
  // mqttClient.setCallback(callback);
}

// Funcion para reconectarse a MQTT
void reconnect() {
  while (!mqttClient.connected()) {
    Serial.println("Intentando conectarse a MQTT...");

    if (mqttClient.connect("arduinoClient")) {
      Serial.println("Conectado a MQTT");
      // mqttClient.subscribe(topic);
    } else {
      Serial.print("Fallo, rc = ");
      Serial.print(mqttClient.state());
      Serial.println("Reintentando en 5 segundos...");
      delay(5000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(10);
  // uint32_t currentFrequency;

  Wire.begin(48, 47); // SDA, SCL

  /* Inicializamos el INA219, se inicializa en el rango mas amplio (32V, 2A) */
  //ina219.setCalibration_32V_1A();
  //ina219.setCalibration_16V_400mA();   

  while (!ina219_c1.begin()) {
    Serial.println("No se encontro el chip INA219 de la celda 1.");
    delay(1000);
  }
  Serial.println("Sensor INA219 de la celda 1 listo.");

  while (!ina219_c2.begin()) {
    Serial.println("No se encontro el chip INA219 de la celda 2.");
    delay(1000);
  }
  Serial.println("Sensor INA219 de la celda 2 listo.");

  while (!ina219_c3.begin()){
    Serial.println("No se encontro el chip INA219 de la celda 3.");
    delay(1000);
  }
  Serial.println("Sensor INA219 de la celda 3 listo.");

  while (!ina219_bat.begin()) {
    Serial.println("No se encontro el chip INA219 de la bateria.");
    delay(1000);
  }
  Serial.println("Sensor INA219 de la bateria listo.");

  Serial.println("Midiendo voltajes y corriente...");

  wifiInit();
  mqttInit();
}

void loop() {
  // Declaración de variables para las lecturas
  float v_celda1 = 0; // Este es el voltaje de la celda 1
  float busVoltage_c2 = 0; // Hay que restar el voltaje de la celda 2 - celda 1 porque estan en serie
  float busVoltage_c3 = 0; // Hay que restar el voltaje de la celda 3 - celda 2 porque estan en serie
  
  float v_bateria = 0; // Voltaje y corriente que esta entregando la bateria
  float i_bateria = 0;

  float v_celda2 = 0;
  float v_celda3 = 0;

  if (!mqttClient.connected()) {
    reconnect();
  }
  mqttClient.loop();

  unsigned long tiempoActual = millis();
  if((tiempoActual - tiempoAnterior) >= intervalo) {
    tiempoAnterior = tiempoActual;

    v_celda1 = ina219_c1.getBusVoltage_V();       // Bus voltage es el voltaje de la carga
    busVoltage_c2 = ina219_c2.getBusVoltage_V();  // Bus voltage es el voltaje de la carga
    busVoltage_c3 = ina219_c3.getBusVoltage_V();  // Bus voltage es el voltaje de la carga

    v_celda2 = busVoltage_c2 - v_celda1;
    v_celda3 = busVoltage_c3 - busVoltage_c2;

    v_bateria = ina219_bat.getBusVoltage_V();
    i_bateria = ina219_bat.getCurrent_mA();

    // Ej - Voltaje en la celda 1: 3.85V
    Serial.print("Voltaje en la celda 1: "); Serial.print(v_celda1, 2); Serial.println("V");
    Serial.print("Voltaje en la celda 2: "); Serial.print(v_celda2, 2); Serial.println("V");
    Serial.print("Voltaje en la celda 3: "); Serial.print(v_celda3, 2); Serial.println("V");

    Serial.print("Voltaje que entrega la batería: "); Serial.print(v_bateria, 2); Serial.println("V");
    Serial.print("Corriente que entrega la batería: "); Serial.print(i_bateria, 2); Serial.println("mA");
    Serial.println("");

    /*
    {
      "vc1": "2.54",
      "vc2": "3.21",
      "vc3": "3.69",
      "vbat": "9.44",
      "ibat": "0.123"
    }
    */
    // "{\"vc1\": \"%f\",\"vc2\": \"%f\",\"vc3\": \"%f\",\"vbat\": \"%f\",\"ibat\": \"%f\"}"
    //sprintf(datos, "{\"vc1\": \"%f\",\"vc2\": \"%f\",\"vc3\": \"%f\",\"vbat\": \"%f\",\"ibat\": \"%f\"}", v_celda1, v_celda2, v_celda3, v_bateria, i_bateria);
    snprintf(datos, sizeof(datos),"{\"vc1\":\"%.2f\",\"vc2\":\"%.2f\",\"vc3\":\"%.2f\",\"vbat\":\"%.2f\",\"ibat\":\"%.2f\"}",v_celda1, v_celda2, v_celda3, v_bateria, i_bateria);
    mqttClient.publish(topic_envio, datos);
  }
}