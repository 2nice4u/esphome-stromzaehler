// esphome-stromzaehler – ESP8266: Absturz-Ausgabe des Arduino-Frameworks stummschalten
//
// Bei einem Absturz schreibt das Framework (postmortem_report) einen Stack-Dump von mehreren KB über
// ets_uart_putc1 direkt auf UART0. Dort hängt bei uns der Lesekopf mit 9600 Baud: Die Ausgabe dauert Sekunden,
// währenddessen schlägt der Software-Watchdog zu und überdeckt den eigentlichen Absturzgrund ("Soft WDT in
// uart_tx_one_char"). Mit -Wl,--wrap=ets_uart_putc1 (boards/hw/esp8266.yaml) landen die Zeichen hier im Leeren;
// ESPHome macht dasselbe schon für ets_putc. Den Bericht (Grund, PC, Backtrace) sichert ESPHome trotzdem im
// RTC-Speicher, siehe diagnose-esp8266.yaml.
#pragma once
#ifdef USE_ESP8266
#include <c_types.h>
extern "C" void IRAM_ATTR __wrap_ets_uart_putc1(char) {}
#endif
