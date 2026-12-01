class_name CannonController
extends Node2D

var angle: float = 0.0
var cooldown: float = 0.0
var recoil: float = 0.0
var flash: float = 0.0
var barrel: Sprite2D
var reduce_flash: bool = false

func _ready() -> void:
	position = Vector2(800, 790)
	barrel = Sprite2D.new()
	barrel.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	barrel.texture = preload("res://assets/art/cannon.png")
	barrel.scale = Vector2.ONE * (188.0 / barrel.texture.get_height())
	add_child(barrel)
	_update_barrel()

func simulate(delta: float, axis: float) -> void:
	angle = clampf(angle + axis * deg_to_rad(100.0) * delta, -deg_to_rad(75.0), deg_to_rad(75.0))
	cooldown = maxf(0.0, cooldown - delta)
	recoil = move_toward(recoil, 0.0, delta * 70.0)
	flash = maxf(0.0, flash - delta)
	_update_barrel()
	queue_redraw()

func aim(target: Vector2) -> void:
	angle = clampf((target - position).angle() + PI * 0.5, -deg_to_rad(75.0), deg_to_rad(75.0))
	_update_barrel()

func direction_vector() -> Vector2:
	return Vector2.UP.rotated(angle)

func muzzle() -> Vector2:
	return position + direction_vector() * 163.0

func fired() -> void:
	cooldown = 0.25
	recoil = 12.0
	flash = 0.08

func _update_barrel() -> void:
	if barrel == null:
		return
	barrel.rotation = angle
	barrel.position = Vector2(0, -75 + recoil).rotated(angle)

func _draw() -> void:
	draw_circle(Vector2(2, 11), 75, Color(0.08, 0.25, 0.23, 0.26), true, -1, true)
	draw_circle(Vector2(0, 4), 72, Color("966d45"), true, -1, true)
	draw_circle(Vector2.ZERO, 72, Color("e6bf7b"), true, -1, true)
	draw_circle(Vector2.ZERO, 66, Color("387b77"), true, -1, true)
	draw_circle(Vector2(-1, -2), 55, Color("67a99a"), true, -1, true)
	draw_arc(Vector2.ZERO, 69, PI, TAU * 0.92, 60, Color("fff1bd"), 3.0, true)
	draw_arc(Vector2.ZERO, 56, 0, TAU, 80, Color("b8d6b7"), 2.0, true)
	for index: int in range(8):
		var p: Vector2 = Vector2.from_angle((index + 0.5) * TAU / 8) * 61
		draw_circle(p, 3.0, Color("b99961"), true, -1, true)
		draw_circle(p - Vector2(0.6, 0.8), 2.0, Color("ffe3a4"), true, -1, true)
	if flash > 0 and not reduce_flash:
		var p: Vector2 = direction_vector() * 163
		draw_circle(p, 18 * flash / 0.08, Color(1, 0.88, 0.5, 0.8))
