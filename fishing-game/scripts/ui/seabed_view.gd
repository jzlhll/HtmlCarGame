class_name SeabedView
extends Node2D

enum Plant { SEA_FAN, SOFT_CORAL, RIBBON_GRASS, FINE_GRASS }

const PLANT_ATLAS: Texture2D = preload("res://assets/art/reef_plants.png")
# 图集四格内的实际根部，落点对齐海床上的礁石。
const ROOTS: Array[Vector2] = [Vector2(0.43, 0.98), Vector2(0.47, 0.98), Vector2(0.35, 0.96), Vector2(0.55, 0.96)]

var background: Sprite2D = Sprite2D.new()
var water: ColorRect = ColorRect.new()
var reef: Node2D = Node2D.new()
var bounds: Rect2 = Rect2(0, 0, 1600, 900)
var plant_mesh: PlaneMesh = PlaneMesh.new()
var plant_materials: Array[ShaderMaterial] = []
var clock: float = 0.0
var current_drift: float = 0.0
var low_quality: bool = false
var water_material: ShaderMaterial

func _ready() -> void:
	background.texture = preload("res://assets/art/seabed.png")
	background.centered = false
	background.scale = Vector2(1600, 900) / background.texture.get_size()
	background.show_behind_parent = true
	add_child(background)
	add_child(reef)
	_build_reef()
	water.size = Vector2(1600, 900)
	water.mouse_filter = Control.MOUSE_FILTER_IGNORE
	water_material = ShaderMaterial.new()
	water_material.shader = preload("res://shaders/water.gdshader")
	water.material = water_material
	add_child(water)

func fit_water(area: Rect2) -> void:
	bounds = area
	var ratio: Vector2 = area.size / background.texture.get_size()
	background.scale = Vector2.ONE * maxf(ratio.x, ratio.y)
	background.position = area.get_center() - background.texture.get_size() * background.scale * 0.5
	# 植被根部跟随底图的同一处礁石，等比裁切后仍能对齐。
	reef.scale = background.texture.get_size() * background.scale / Vector2(1600, 900)
	reef.position = background.position
	water.position = area.position
	water.size = area.size

func _build_reef() -> void:
	# 所有植被共用一张细分平面，每种形态共用材质，只在入场时建立网格。
	plant_mesh.orientation = PlaneMesh.FACE_Z
	plant_mesh.size = Vector2.ONE
	plant_mesh.subdivide_width = 7
	plant_mesh.subdivide_depth = 11
	for species: int in Plant.values():
		var surface: ShaderMaterial = ShaderMaterial.new()
		surface.shader = preload("res://shaders/reef_plant.gdshader")
		surface.set_shader_parameter("atlas_region", Vector4((species % 2) * 0.5, floori(species / 2.0) * 0.5, 0.5, 0.5))
		surface.set_shader_parameter("flex", 0.074 if species in [Plant.RIBBON_GRASS, Plant.FINE_GRASS] else 0.026)
		plant_materials.append(surface)
	_place_plant(Plant.SEA_FAN, Vector2(44, 546), Vector2(219, 166))
	_place_plant(Plant.FINE_GRASS, Vector2(118, 622), Vector2(87, 93))
	_place_plant(Plant.SOFT_CORAL, Vector2(1545, 596), Vector2(129, 119))
	_place_plant(Plant.SEA_FAN, Vector2(1498, 713), Vector2(188, 146))
	_place_plant(Plant.SOFT_CORAL, Vector2(113, 763), Vector2(102, 95))
	_place_plant(Plant.RIBBON_GRASS, Vector2(205, 808), Vector2(146, 133))
	_place_plant(Plant.FINE_GRASS, Vector2(1381, 826), Vector2(132, 125))

func _place_plant(species: Plant, root: Vector2, extent: Vector2) -> void:
	var plant: MeshInstance2D = MeshInstance2D.new()
	plant.mesh = plant_mesh
	plant.texture = PLANT_ATLAS
	plant.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	plant.material = plant_materials[species]
	plant.scale = extent
	plant.position = root + (Vector2(0.5, 0.5) - ROOTS[species]) * extent
	reef.add_child(plant)

func simulate(delta: float, reduced_flash: bool, current: float = 0.0) -> void:
	clock += delta
	current_drift = fposmod(current_drift + current * delta * 42.0, bounds.size.x)
	for surface: ShaderMaterial in plant_materials:
		surface.set_shader_parameter("current_time", clock)
		surface.set_shader_parameter("tidal_current", current)
	water_material.set_shader_parameter("water_time", clock)
	water_material.set_shader_parameter("strength", 0.008 if reduced_flash or low_quality else 0.024)
	queue_redraw()

func _draw() -> void:
	var count: int = 8 if low_quality else 24
	for index: int in range(count):
		var phase: float = index * 12.718
		var p: Vector2 = Vector2(bounds.position.x + fposmod(index * 163.72 + current_drift + sin(clock * 0.4 + phase) * 17, bounds.size.x), bounds.end.y - 140 - fposmod(clock * (9 + index % 8) + index * 49.3, bounds.size.y - 220))
		var radius: float = 1.0 + (index % 4) * 0.6
		draw_arc(p, radius, 0.2, 5.0, 12, Color(0.88, 1.0, 0.96, 0.40), 1, true)
