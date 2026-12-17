// Speicher im PSRAM für große Puffer (ESP32-S3 mit PSRAM): ESPHome nutzt für new/malloc nur den internen RAM,
// das PSRAM geht nur ausdrücklich über heap_caps. Ohne PSRAM (oder am PC) fällt es auf den normalen Speicher zurück.
#pragma once
#include <cstddef>
#include <cstdlib>
#include <string>
#include <vector>
#ifdef USE_ESP32
#include <esp_heap_caps.h>
#endif

namespace tsim {

template<class T> struct PsramAlloc {
  using value_type = T;
  PsramAlloc() = default;
  template<class U> PsramAlloc(const PsramAlloc<U> &) {}
  T *allocate(size_t n) {
    void *p = nullptr;
#ifdef USE_ESP32
    p = heap_caps_malloc(n * sizeof(T), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (p == nullptr) p = heap_caps_malloc(n * sizeof(T), MALLOC_CAP_8BIT);
#else
    p = malloc(n * sizeof(T));
#endif
    if (p == nullptr) abort();   // Ausnahmen sind abgeschaltet; vorher wird der freie Speicher geprüft
    return static_cast<T *>(p);
  }
  void deallocate(T *p, size_t) {
#ifdef USE_ESP32
    heap_caps_free(p);
#else
    free(p);
#endif
  }
  template<class U> bool operator==(const PsramAlloc<U> &) const { return true; }
  template<class U> bool operator!=(const PsramAlloc<U> &) const { return false; }
};

using PsramString = std::basic_string<char, std::char_traits<char>, PsramAlloc<char>>;

}  // namespace tsim
