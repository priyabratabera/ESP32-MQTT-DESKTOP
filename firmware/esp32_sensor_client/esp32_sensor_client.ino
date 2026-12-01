/*
 * SensorOps – ESP32 telemetry client (Arduino core for ESP32)
 * Posts a JSON reading to the SensorOps ingest API every 10 seconds.
 *
 * 1. Set WIFI_SSID / WIFI_PASS, API_URL (your machine's LAN IP) and DEVICE_KEY (INGEST_API_KEY from backend/.env).
 * 2. HARDWARE_ID must match a device registered in the `devices` table (e.g. ESP32-0001).
 * 3. Replace readTemperature()/readHumidity() with your real sensor (DHT22, BME280, SHT31…).
 */
#include <WiFi.h>
#include <HTTPClient.h>

const char* WIFI_SSID   = "your-wifi";
const char* WIFI_PASS   = "your-password";
const char* API_URL     = "http://192.168.1.10:4000/api/v1/telemetry/ingest";
const char* DEVICE_KEY  = "paste-INGEST_API_KEY-here";
const char* HARDWARE_ID = "ESP32-0001";
const char* FIRMWARE    = "2.4.1";

float readTemperature() { return temperatureRead(); }          // on-die sensor as placeholder
float readHumidity()    { return 45.0 + (esp_random() % 100) / 20.0; }

void connectWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print('.'); }
  Serial.printf("\nConnected: %s\n", WiFi.localIP().toString().c_str());
}

void setup() {
  Serial.begin(115200);
  connectWifi();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWifi();

  char body[256];
  snprintf(body, sizeof(body),
    "{\"hardwareId\":\"%s\",\"temperature\":%.2f,\"humidity\":%.2f,\"rssi\":%d,\"firmwareVersion\":\"%s\",\"ipAddress\":\"%s\"}",
    HARDWARE_ID, readTemperature(), readHumidity(), WiFi.RSSI(), FIRMWARE, WiFi.localIP().toString().c_str());

  HTTPClient http;
  http.begin(API_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  int code = http.POST(body);
  Serial.printf("POST %d %s\n", code, code > 0 ? http.getString().c_str() : http.errorToString(code).c_str());
  http.end();

  delay(10000);
}
