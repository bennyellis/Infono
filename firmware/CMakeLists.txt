cmake_minimum_required(VERSION 3.16)
project(infono_firmware VERSION 0.1.0 LANGUAGES C CXX)

# Portable firmware core. No dependencies, no exceptions, no RTTI, no heap.
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(INFONO_BUILD_TESTS "Build the native test runner" ON)
option(INFONO_BUILD_TOOLS "Build the parameter dump and offline simulator CLI" ON)
set(INFONO_MAX_SAMPLE_RATE 96000 CACHE STRING "Largest supported sample rate (sizes static buffers)")
set(INFONO_MAX_BLOCK 256 CACHE STRING "Largest internal processing block in frames")

set(INFONO_CORE_SOURCES
  core/params.cpp
  core/engine.cpp
  core/device.cpp
  core/api.cpp
  protocol/protocol.cpp
  diagnostics/selftest.cpp)

add_library(infono_core STATIC ${INFONO_CORE_SOURCES})
target_include_directories(infono_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/include)
target_compile_definitions(infono_core PUBLIC
  INFONO_MAX_SAMPLE_RATE=${INFONO_MAX_SAMPLE_RATE} INFONO_MAX_BLOCK=${INFONO_MAX_BLOCK})
if(MSVC)
  target_compile_options(infono_core PRIVATE /W4 /GR- /fp:precise)
else()
  target_compile_options(infono_core PRIVATE -Wall -Wextra -Wno-unused-parameter -fno-exceptions -fno-rtti -ffp-contract=off)
endif()

if(INFONO_BUILD_TESTS)
  enable_testing()
  add_executable(infono_tests ../tests/firmware/test_main.cpp)
  target_link_libraries(infono_tests PRIVATE infono_core)
  add_test(NAME firmware_selftest COMMAND infono_tests)
endif()

if(INFONO_BUILD_TOOLS)
  add_executable(infono_paramdump ../tools/paramdump.cpp)
  target_link_libraries(infono_paramdump PRIVATE infono_core)
  add_executable(infono_sim_cli ../simulator/cli/infono_sim_cli.cpp)
  target_link_libraries(infono_sim_cli PRIVATE infono_core)
endif()
