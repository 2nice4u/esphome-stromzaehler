// esphome-zaehler-testgeraet – Testgerät für esphome-stromzaehler: Zähler-Simulator (UART), OpenDTU-Simulator
// (eigener HTTP-Server) und Stromschalter für den Prüfling (MOSFET/Optokoppler) mit automatischen Zyklen.
#pragma once
#include "esphome/core/component.h"
#include "esphome/core/hal.h"
#include "esphome/core/log.h"
#include "esphome/components/uart/uart.h"
#include "sim.h"
#include "opendtu.h"
#include "pruefling.h"
#include "zeit.h"
#include <string>
#include <vector>

namespace esphome::testgeraet {

enum Protokoll : uint8_t { P_SML = 0, P_D0_PUSH, P_D0_ABFRAGE };
static const int MODUS_MIX = tsim::M_ANZAHL;        // 9
static const int MODUS_PAUSE = tsim::M_ANZAHL + 1;  // 10 = Lesekopf ab, nichts senden

class Testgeraet : public Component, public uart::UARTDevice {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::AFTER_WIFI; }

  void set_strom_pin(GPIOPin *p) { strom_pin_ = p; }
  void set_dtu_port(uint16_t p) { dtu_port_ = p; }

  // ---- Zähler-Simulator
  void zaehler(bool an) { z_an_ = an; naechste_ = 0; }
  bool zaehler() const { return z_an_; }
  void protokoll(int p);
  void modus(int m) { modus_ = m; }
  void takt(uint32_t ms) { takt_ms_ = ms < 20 ? 20 : ms; }
  void basis(float w) { basis_w_ = w; }
  void profil(int p) { profil_ = p; }
  void zaehler_null() { for (auto &x : gesendet_) x = 0; tele_ = 0; bytes_ = 0; ausgelassen_ = 0; }
  uint32_t gesendet(int e) const { return gesendet_[e]; }   // 0 gültig, 1 Fehler, 2 still/kein Telegramm
  uint32_t telegramme() const { return tele_; }

  // ---- OpenDTU-Simulator
  tsim::OpenDtuSim &dtu() { return dtu_; }

  // ---- Strom des Prüflings
  void strom(bool an);
  bool strom() const { return strom_an_; }
  void zyklus_start(uint32_t n, uint32_t aus_s, uint32_t an_s);
  void zyklus_stop() { zyk_soll_ = 0; if (!strom_an_) strom(true); }
  uint32_t zyklen() const { return zyk_ist_; }
  void zyklus_cfg(uint32_t n, uint32_t aus_s, uint32_t an_s) { zyk_soll_cfg_ = n; zyk_aus_cfg_ = aus_s; zyk_an_cfg_ = an_s; }

  // ---- Prüfling beobachten und belasten
  tsim::Pruefling &pruefling() { return p_; }
  void belastung(bool an, uint32_t dauer_s) {
    if (an) { p_.last_dauer_s = dauer_s; p_.last_start_ms = tsim::jetzt_ms(); }
    p_.last_an = an;
  }

  // ---- Zeitserver (NTP) mit Testzeit
  tsim::ZeitServer &zeit() { return zeit_; }
  void zeit_modus(int m) { zeit_.modus = m; if (m != 2) zt_auto_ = false; }
  void zeit_springen(int art);                 // tsim::Sprung – 2 min vor das nächste Ereignis
  void zeit_echt();                            // Testzeit = echte Zeit
  void zeit_auto(bool an) { zt_auto_ = an; zt_auto_naechste_ = 0; }
  bool zeit_auto() const { return zt_auto_; }
  void zeit_auto_min(uint32_t m) { zt_auto_min_ = m < 1 ? 1 : m; }
  void pruefling_zeitserver(const std::string &wert);   // am Prüfling "Zeitserver" setzen (leer = Standard)

  // ---- Testpläne
  void plan_start(int nr);
  void plan_stop(const char *grund = "abgebrochen");
  bool plan_laeuft() const { return plan_ >= 0; }

  std::string status_json();

 protected:
  void konfig_(uint32_t baud, uint8_t bits, bool gerade);
  bool senden_(const uint8_t *d, size_t n);   // false: vorheriges Telegramm noch nicht raus, nichts übernommen
  void ausgeben_();                           // Zwischenspeicher stückweise an den UART (blockiert nie)
  std::vector<uint8_t> warte_;                // Telegramm, das gerade gesendet wird
  size_t warte_pos_{0};
  void d0_abfrage_loop_(uint32_t jetzt);
  int waehle_modus_();
  void zyklus_loop_(uint32_t jetzt);
  void plan_loop_(uint32_t jetzt);
  void plan_schritt_(int i);
  void plan_auswerten_();

  tsim::Pruefling p_;
  tsim::ZeitServer zeit_;
  bool zt_auto_{false};
  uint32_t zt_auto_min_{3}, zt_auto_naechste_{0}, zt_spruenge_{0}, zt_holen_ms_{0};
  std::string zt_msg_;
  void pruefling_post_(const std::string &pfad);   // POST an den Prüfling im Hintergrund (blockiert nie)
  int plan_{-1}, plan_schritt_nr_{0};
  uint32_t plan_schritt_ende_{0}, plan_start_s_{0}, plan_ref_von_{0}, plan_ref_bis_{0}, plan_erh_von_{0};
  uint32_t plan_gut_start_{0};
  uint32_t plan_gut_von_s_{0};   // ab hier werden gesendete und empfangene Telegramme verglichen
  std::string plan_ergebnis_;
  bool plan_bestanden_{false};
  std::string start_grund_;      // warum das Testgerät zuletzt (neu) gestartet ist
  std::string absturz_;          // Absturzbericht des letzten Starts (Zeilen von esp32.crash), sonst leer
  bool absturz_sammeln_{false};
  void absturz_lesen_();
  void spur_setzen_(bool aktiv);  // laufenden Plan im RTC-Speicher vermerken (übersteht einen Neustart)
  void spur_pruefen_();          // nach dem Start: Plan durch Neustart abgebrochen?

  GPIOPin *strom_pin_{nullptr};
  uint16_t dtu_port_{8080};
  tsim::OpenDtuSim dtu_;

  bool z_an_{false};
  int prot_{P_SML}, modus_{tsim::M_GUT}, profil_{0};
  uint32_t takt_ms_{1000};
  float basis_w_{800};
  uint32_t naechste_{0}, zuletzt_ms_{0}, sende_bis_{0};
  uint32_t gesendet_[3]{0, 0, 0}, tele_{0}, bytes_{0}, ausgelassen_{0};
  int letzter_modus_{-1};
  tsim::Werte w_;
  std::mt19937 rng_{4711};
  uint32_t baud_{9600};

  // D0-Abfrage (Modus C)
  enum { A_RUHE, A_KENNUNG, A_WARTE_ACK, A_UMSCHALTEN, A_SENDEN, A_ZURUECK } a_zust_{A_RUHE};
  std::string a_puffer_;
  uint32_t a_zeit_{0};
  uint32_t a_anfragen_{0};

  // Strom
  bool strom_an_{true};
  uint32_t zyk_soll_cfg_{20}, zyk_aus_cfg_{5}, zyk_an_cfg_{90};
  uint32_t zyk_soll_{0}, zyk_ist_{0}, zyk_aus_ms_{10000}, zyk_an_ms_{60000}, zyk_naechste_{0};
};

}  // namespace esphome::testgeraet
