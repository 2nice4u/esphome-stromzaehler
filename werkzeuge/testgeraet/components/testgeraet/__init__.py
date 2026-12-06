"""Testgerät für esphome-stromzaehler: Zähler-Simulator, OpenDTU-Simulator, Stromschalter für den Prüfling."""
import esphome.codegen as cg
import esphome.config_validation as cv
from esphome import pins
from esphome.components import logger, uart
from esphome.const import CONF_ID

DEPENDENCIES = ["uart"]
CODEOWNERS = ["@2nice4u"]

CONF_STROM_PIN = "strom_pin"
CONF_OPENDTU_PORT = "opendtu_port"

ns = cg.esphome_ns.namespace("testgeraet")
Testgeraet = ns.class_("Testgeraet", cg.Component, uart.UARTDevice)

CONFIG_SCHEMA = (
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(Testgeraet),
            cv.Optional(CONF_STROM_PIN): pins.gpio_output_pin_schema,
            cv.Optional(CONF_OPENDTU_PORT, default=8080): cv.port,
        }
    )
    .extend(cv.COMPONENT_SCHEMA)
    .extend(uart.UART_DEVICE_SCHEMA)
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    await uart.register_uart_device(var, config)
    cg.add(var.set_dtu_port(config[CONF_OPENDTU_PORT]))
    # Absturzbericht des letzten Starts mitlesen und im Webinterface zeigen
    logger.request_log_listener()
    if CONF_STROM_PIN in config:
        pin = await cg.gpio_pin_expression(config[CONF_STROM_PIN])
        cg.add(var.set_strom_pin(pin))
