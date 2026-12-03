extends Node2D

# 景深生物仅绘制在海床与植被之间，位置使用海床底图的设计坐标。
enum Species { JELLY, EEL, TUNICATE, BASKET_STAR, SEADRAGON, SLUG, OCTOPUS, SAILOR, BLUE_BUTTON, LAMPFISH }
const ATLAS = preload("res://assets/art/reef_fauna.png")
const LAMPFISH = preload("res://assets/art/lanternfish.png")
# 按实际轮廓裁切，保留蛇鳗尾尖和篮海星分叉腕的边缘。
const REGIONS: Array[Rect2] = [
	Rect2(0, 0, 394, 403), Rect2(399, 125, 450, 218), Rect2(861, 0, 393, 404),
	Rect2(0, 406, 394, 395), Rect2(396, 415, 458, 379), Rect2(854, 461, 400, 268),
	Rect2(0, 811, 395, 408), Rect2(399, 843, 424, 334), Rect2(826, 812, 428, 388),
]
const LIGHT_TEXTURE = preload("res://resources/bioluminescence.tres")
var layout_ratio := Vector2.ONE
var bodies: Array[MeshInstance2D] = []
var lights: Array[PointLight2D] = []
var plane := PlaneMesh.new()

func _ready() -> void:
	plane.orientation = PlaneMesh.FACE_Z
	plane.size = Vector2.ONE
	plane.subdivide_width = 12
	plane.subdivide_depth = 8
	_place(Species.JELLY, 108.0)
	_place(Species.EEL, 135.0)
	_place(Species.TUNICATE, 62.0)
	_place(Species.BASKET_STAR, 93.0)
	_place(Species.SEADRAGON, 110.0)
	_place(Species.SLUG, 47.0)
	_place(Species.OCTOPUS, 75.0)
	_place(Species.SAILOR, 57.0)
	_place(Species.BLUE_BUTTON, 43.0)
	for width: float in [88.0, 69.0, 77.0]:
		_place(Species.LAMPFISH, width)
		var light := PointLight2D.new()
		light.texture = LIGHT_TEXTURE
		light.texture_scale = width / 45.0
		light.color = Color(0.38, 0.91, 1.0)
		light.enabled = false
		add_child(light)
		lights.append(light)
	animate(0.0, 0.0, false)

func _place(species: Species, width: float) -> void:
	var is_lampfish := species == Species.LAMPFISH
	var image: Texture2D = LAMPFISH if is_lampfish else ATLAS
	var region := Rect2(Vector2.ZERO, image.get_size()) if is_lampfish else REGIONS[species]
	var surface := ShaderMaterial.new()
	surface.shader = preload("res://shaders/ambient_fauna.gdshader")
	surface.set_shader_parameter("species", int(species))
	surface.set_shader_parameter("atlas_region", Vector4(region.position.x / image.get_width(),
		region.position.y / image.get_height(), region.size.x / image.get_width(), region.size.y / image.get_height()))
	var body := MeshInstance2D.new()
	body.mesh = plane
	body.texture = image
	body.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	body.material = surface
	body.scale = Vector2(width, width * region.size.y / region.size.x)
	body.modulate = Color(0.78, 0.91, 0.94, 0.76)
	add_child(body)
	bodies.append(body)

func animate(seconds: float, night: float, low_quality: bool) -> void:
	for index: int in range(bodies.size()):
		var body := bodies[index]
		var surface := body.material as ShaderMaterial
		var t := seconds + index * 3.7
		var bob := sin(t * 0.64)
		var at := Vector2.ZERO
		match index:
			Species.JELLY:
				at = Vector2(_crossing(270, seconds * 6.5), 244 + 32 * sin(t * 0.12) + 4 * bob)
			Species.EEL:
				at = Vector2(_crossing(290, seconds * 17.0), 526 + 19 * sin(t * 0.22))
			Species.TUNICATE:
				at = Vector2(1451, 597)
			Species.BASKET_STAR:
				at = Vector2(90, 638)
			Species.SEADRAGON:
				at = Vector2(_crossing(874, seconds * 8.7), 402 + 17 * sin(t * 0.24))
			Species.SLUG:
				# 在左下礁面的短路径往返，两端逐渐转身。
				var crawl := t * 0.054
				at = Vector2(207 + 33 * sin(crawl), 800 + 5 * sin(crawl))
				body.scale.x = 47.0 * clampf(cos(crawl) * 5.0, -1.0, 1.0)
			Species.OCTOPUS:
				at = Vector2(_crossing(1120, seconds * 9.5), 585 + 22 * sin(t * 0.19) + 4 * bob)
			Species.SAILOR, Species.BLUE_BUTTON:
				at = Vector2(_crossing(430 if index == Species.SAILOR else 1050, seconds * 10.5),
					(65 if index == Species.SAILOR else 85) + 3.5 * sin(t * 0.8))
				body.rotation = 0.055 * bob
			_:
				var slot := index - Species.LAMPFISH
				var direction := -1.0 if slot == 1 else 1.0
				at = Vector2(_crossing(190 + slot * 580, seconds * 22.0 * direction),
					420 + slot * 128 + 21 * sin(t * 0.25))
				body.scale.x = absf(body.scale.x) * direction
				body.modulate.a = lerpf(0.20, 0.98, night)
				surface.set_shader_parameter("emission", night)
				var light := lights[slot]
				light.position = at * layout_ratio + Vector2(0, 9)
				light.enabled = night > 0.001 and (not low_quality or slot != 1)
				light.energy = night * 1.15
		body.position = at * layout_ratio
		surface.set_shader_parameter("swim_time", t)

func _crossing(start: float, distance_travelled: float) -> float:
	return fposmod(start + distance_travelled + 100.0, 1800.0) - 100.0
