class_name NetDefinition
extends Resource

const ROUND: String = "round"
const LONG: String = "long"
const SHAPE_NAMES: Dictionary[String, String] = {ROUND: "团网", LONG: "长网"}
const LONG_SCALE: Vector2 = Vector2(1.6, 1.0 / 1.6)

@export var id: String = ""
@export var display_name: String = ""
@export var icon: Texture2D
@export var tier: int = 1
@export var mesh_texture: Texture2D
@export var coin_cost: int = 6
@export var ammo_cost: int = 1
@export var radius: float = 64.0
@export var probability_factor: float = 0.55
@export var effect_theme: Color = Color.CYAN

func freeze(shape: String = ROUND) -> Dictionary:
	return {"id": id, "coin_cost": coin_cost, "ammo_cost": ammo_cost,
		"radius": radius, "probability_factor": probability_factor, "color": effect_theme.to_html(),
		"texture_path": mesh_texture.resource_path, "shape": shape}
