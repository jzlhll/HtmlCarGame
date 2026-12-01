class_name FishActor
extends Node2D

enum State { ENTERING, SWIMMING, CAPTURED, REWARDING, ESCAPING, REMOVED }
var definition: FishDefinition
var collision_radius: float
var instance_id: int = 0
var school_id: int = 0
var tidal: bool = false
var state: State = State.ENTERING
var origin: Vector2
var direction: int = 1
var speed: float = 60.0
var age: float = 0.0
var phase: float = 0.0
var amplitude: float = 35.0
var life: float = 40.0
var hit_time: float = 0.0
var body: Polygon2D
var shadow: Polygon2D
var starwing_aura: ShaderMaterial
var fish_material: ShaderMaterial

func setup(config: FishDefinition, snapshot: Dictionary) -> void:
	definition = config
	collision_radius = definition.world_length * maxf(definition.collision_ratio.x, definition.collision_ratio.y)
	instance_id = int(snapshot.id)
	school_id = int(snapshot.school)
	tidal = bool(snapshot.get("tidal", false))
	origin = Vector2(snapshot.origin[0], snapshot.origin[1])
	position = Vector2(snapshot.position[0], snapshot.position[1])
	direction = int(snapshot.direction)
	speed = float(snapshot.speed)
	age = float(snapshot.age)
	phase = float(snapshot.phase)
	amplitude = float(snapshot.amplitude)
	life = float(snapshot.life)
	hit_time = float(snapshot.get("hit_time", 0.0))
	_build_body()
	scale.x = float(direction)
	var lane_angle: float = atan2(cos(age * 0.47 + phase) * amplitude * 0.47, speed) * direction * 0.28
	rotation = float(snapshot.get("rotation", lane_angle))

func _build_body() -> void:
	texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	var source: Texture2D = definition.texture
	var region: Rect2 = Rect2(Vector2.ZERO, source.get_size())
	var texture: Texture2D = source
	if source is AtlasTexture:
		region = (source as AtlasTexture).region
		texture = (source as AtlasTexture).atlas
	var width: float = definition.world_length
	var height: float = width * region.size.y / region.size.x
	var wide_fins: bool = definition.id in ["manta_ray", "starwing_bonus"]
	var rows: int = 12 if wide_fins else 6
	var vertices: PackedVector2Array = []
	var uvs: PackedVector2Array = []
	var cells: Array[PackedInt32Array] = []
	for row: int in range(rows + 1):
		var v: float = float(row) / rows
		var local_y: float = (v - 0.5) * height
		if definition.id == "starwing_bonus":
			# 仅展开胸鳍，躯干和头部保持贴图原有比例。
			var spread: float = smoothstep(0.12, 0.48, absf(v - 0.5))
			local_y += signf(local_y) * spread * (width * 1.26 - height) * 0.5
		for col: int in range(25):
			var ratio: Vector2 = Vector2(col / 24.0, v)
			vertices.append(Vector2((ratio.x - 0.5) * width, local_y))
			uvs.append(region.position + ratio * region.size)
	for row: int in range(rows):
		for col: int in range(24):
			var index: int = row * 25 + col
			cells.append(PackedInt32Array([index, index + 1, index + 26, index + 25]))
	fish_material = ShaderMaterial.new()
	fish_material.shader = preload("res://shaders/fish.gdshader")
	fish_material.set_shader_parameter("fish_width", width)
	fish_material.set_shader_parameter("tail_rate", clampf(8.6 - definition.length * 0.013, 2.4, 8.0))
	fish_material.set_shader_parameter("wide_fins", wide_fins)
	fish_material.set_shader_parameter("swim_time", age + phase)
	if definition.id == "starwing_bonus":
		fish_material.set_shader_parameter("wing_open", smoothstep(0.0, 1.0, age))
	shadow = Polygon2D.new()
	shadow.polygon = vertices
	shadow.uv = uvs
	shadow.polygons = cells
	shadow.texture = texture
	shadow.material = fish_material
	var shadow_offset: float = clampf(width * 0.11, 8, 34)
	shadow.position = Vector2(direction * shadow_offset * 0.45, shadow_offset)
	shadow.modulate = Color(0.015, 0.10, 0.13, 0.28)
	if definition.spawn_kind == "shark":
		shadow.modulate.a = 0.46
	shadow.scale = Vector2(0.94, 0.80)
	add_child(shadow)
	if definition.reward_mode == "bonus_direct":
		fish_material.set_shader_parameter("starwing", true)
		var glow: Polygon2D = Polygon2D.new()
		var bounds := PackedVector2Array([Vector2(-1.57, -0.84), Vector2(0.73, -0.84), Vector2(0.73, 0.84), Vector2(-1.57, 0.84)])
		glow.polygon = bounds
		glow.scale = Vector2.ONE * width
		starwing_aura = ShaderMaterial.new()
		starwing_aura.shader = preload("res://shaders/starwing_aura.gdshader")
		starwing_aura.set_shader_parameter("event_time", age + phase)
		glow.material = starwing_aura
		add_child(glow)
	body = Polygon2D.new()
	body.polygon = vertices
	body.uv = uvs
	body.polygons = cells
	body.texture = texture
	body.material = fish_material
	add_child(body)

static func tide_offset(slot: int, seconds: float) -> Vector2:
	var column: int = floori(slot / 2.0)
	var side: float = -1.0 if slot % 2 == 0 else 1.0
	var loose := Vector2(-column * 48, ((slot * 3) % 7 - 3) * 24)
	var packed := Vector2(-column * 20 + side * 7, side * 11 + (column % 2) * 8)
	var fork := Vector2(-column * 43, side * (78 + (column % 2) * 17))
	var offset: Vector2 = loose.lerp(packed, smoothstep(5.0, 8.0, seconds))
	offset = offset.lerp(fork, smoothstep(9.6, 12.6, seconds))
	# 整队沿礁缘向上拐弯，两路分开后才回到平缓的鱼道。
	offset.y -= 55 * smoothstep(5.0, 8.0, seconds) * (1.0 - smoothstep(10.0, 14.0, seconds))
	return offset

func simulate(delta: float, reduce_flash: bool, shark_position: Vector2, water: Rect2 = ShotSystem.WATER) -> void:
	if state in [State.CAPTURED, State.REWARDING, State.REMOVED]:
		return
	var previous_age: float = age
	var previous_position: Vector2 = position
	age += delta
	life = maxf(0.0, life - delta)
	hit_time = maxf(0.0, hit_time - delta)
	var slow: float = 0.78 if hit_time > 0 else 1.0
	position.x += direction * speed * slow * delta
	var lane_y: float = origin.y + sin(age * 0.47 + phase) * amplitude
	if definition.spawn_kind == "school":
		# 成员共用队形节奏，越靠后的鱼赶上的距离越长。只应用本步位移，读档可沿用已存的位置。
		var slot: int = clampi(instance_id - school_id - 1, 0, definition.group_range.y - 1)
		if tidal:
			var offset: Vector2 = tide_offset(slot, age)
			position.x += offset.x - tide_offset(slot, previous_age).x
			lane_y = origin.y + offset.y + sin(age * 1.5 + phase) * 5.0
		else:
			var closing_step: float = (cos(previous_age * 0.8) - cos(age * 0.8)) * 7.0
			position.x += direction * slot * closing_step
		if shark_position != Vector2.INF:
			var clearance: float = maxf(0, 120 - absf(lane_y - shark_position.y))
			var proximity: float = 1.0 - smoothstep(180, 370, absf(position.x - shark_position.x))
			lane_y += clearance * proximity * (-1.0 if origin.y < shark_position.y else 1.0)
		position.y = move_toward(position.y, lane_y, delta * 125)
	else:
		position.y = lane_y
	var travel: Vector2 = position - previous_position
	var bank: float = clampf(atan2(travel.y, absf(travel.x)) * direction, -0.48, 0.48)
	rotation = lerp_angle(rotation, bank, 1.0 - exp(-delta * 4.5))
	fish_material.set_shader_parameter("swim_time", age + phase)
	fish_material.set_shader_parameter("hit", hit_time / 0.18)
	fish_material.set_shader_parameter("reduce_flash", reduce_flash)
	if starwing_aura:
		starwing_aura.set_shader_parameter("event_time", age + phase)
		starwing_aura.set_shader_parameter("calm", reduce_flash)
		if previous_age < 1.0:
			fish_material.set_shader_parameter("wing_open", smoothstep(0.0, 1.0, age))
	if definition.id == "pufferfish":
		body.scale = Vector2.ONE * (1 + hit_time / 0.18 * 0.10)
	var half: float = definition.world_length * 0.5
	if position.x > half + water.position.x and position.x < water.end.x - half and state == State.ENTERING:
		state = State.SWIMMING
	if life <= 0 or (direction == 1 and position.x > water.end.x + 130 + half) or (direction == -1 and position.x < water.position.x - 130 - half):
		state = State.REMOVED
	elif (direction == 1 and position.x > water.end.x - half) or (direction == -1 and position.x < water.position.x + half):
		if state == State.SWIMMING:
			state = State.ESCAPING

func can_capture() -> bool:
	return state == State.SWIMMING

func hit() -> void:
	hit_time = 0.18

func collision_polygon() -> PackedVector2Array:
	var points: PackedVector2Array = []
	var radii: Vector2 = definition.collision_ratio * definition.world_length
	for index: int in range(24):
		var angle: float = index * TAU / 24.0
		points.append(to_global(Vector2(cos(angle), sin(angle)) * radii))
	return points

func snapshot() -> Dictionary:
	return {"id": instance_id, "definition": definition.id, "school": school_id,
		"position": [position.x, position.y], "origin": [origin.x, origin.y],
		"direction": direction, "speed": speed, "age": age, "phase": phase, "tidal": tidal,
		"amplitude": amplitude, "life": life, "rotation": rotation, "hit_time": hit_time}
