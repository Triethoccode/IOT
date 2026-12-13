#pragma once
#define DHT11 11
#define DHT22 22
class DHT {
public:
  DHT(int,int) {}
  void begin() {}
  float readHumidity() { return 60; }
  float readTemperature() { return 30; }
};
