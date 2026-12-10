// Concrete definition of the opaque infono_instance handle (shared by api.cpp and selftest.cpp).
#pragma once
#include "device.hpp"

struct infono_instance {
  u32 magic;
  infono::Device dev;
};
