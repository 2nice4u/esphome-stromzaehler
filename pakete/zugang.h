// esphome-stromzaehler – Web-Zugangsschutz zur Laufzeit setzen (pakete/zugang.yaml)
#pragma once
#include <cstring>
#include <string>
#include "esphome/components/web_server_base/web_server_base.h"

namespace zugang {

// Benutzer und Passwort für Dashboard/Web-Server setzen; leerer Benutzer oder leeres Passwort = kein Schutz.
// Der Web-Server läuft in einer eigenen Task und liest die Zeiger jederzeit – deshalb neue Kopien anlegen und
// die alten nie freigeben (ein paar Bytes je Änderung, Änderungen sind selten).
inline void anwenden(const std::string &benutzer, const std::string &passwort) {
  auto *ws = esphome::web_server_base::global_web_server_base;
  if (ws == nullptr) return;
  if (benutzer.empty() || passwort.empty()) {
    ws->set_auth_username(nullptr);      // zuerst den Benutzer: ohne ihn gilt "kein Schutz"
    ws->set_auth_password(nullptr);
    return;
  }
  ws->set_auth_password(strdup(passwort.c_str()));
  ws->set_auth_username(strdup(benutzer.c_str()));
}

}  // namespace zugang
