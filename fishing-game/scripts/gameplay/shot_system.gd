class_name ShotSystem
extends Node2D

const WATER: Rect2 = Rect2(40, 102, 1520, 664)
var water: Rect2 = WATER
var shots: Array[Dictionary] = []

func launch(id: int, start: Vector2, direction: Vector2, net: Dictionary) -> void:
	shots.append({"id": id, "position": [start.x, start.y], "direction": [direction.x, direction.y], "net": net.duplicate(true), "life": 3.0})

func simulate(delta: float, fishes: Array[FishActor], resolve: Callable) -> void:
	# 数组始终按 shot_id 的发射顺序处理，同一物理步内结算稳定。
	var remaining: Array[Dictionary] = []
	for shot: Dictionary in shots:
		var start: Vector2 = Vector2(shot.position[0], shot.position[1])
		var direction: Vector2 = Vector2(shot.direction[0], shot.direction[1])
		var end: Vector2 = start + direction * 860 * delta
		var midpoint: Vector2 = (start + end) * 0.5
		var half_step: float = start.distance_to(midpoint)
		var nearest: float = 2.0
		for fish: FishActor in fishes:
			if not fish.can_capture():
				continue
			# 短弹道和鱼体的外接圆不相交时，跳过逐边扫掠。
			var reach: float = half_step + fish.collision_radius
			if midpoint.distance_squared_to(fish.global_position) > reach * reach:
				continue
			var polygon: PackedVector2Array = fish.collision_polygon()
			if Geometry2D.is_point_in_polygon(start, polygon):
				nearest = 0.0
				break
			for index: int in range(polygon.size()):
				var point: Variant = Geometry2D.segment_intersects_segment(start, end, polygon[index], polygon[(index + 1) % polygon.size()])
				if point != null:
					var fraction: float = start.distance_to(point) / maxf(0.001, start.distance_to(end))
					nearest = minf(nearest, fraction)
		shot.life = maxf(0.0, float(shot.life) - delta)
		var impact: bool = nearest <= 1.0
		if impact:
			end = start.lerp(end, nearest)
		elif not water.has_point(end):
			# 取本步与水面边界的交点，不能让炮弹穿越操作栏。
			var ratio: float = 1.0
			if end.x < water.position.x:
				ratio = minf(ratio, (water.position.x - start.x) / (end.x - start.x))
			if end.x > water.end.x:
				ratio = minf(ratio, (water.end.x - start.x) / (end.x - start.x))
			if end.y < water.position.y:
				ratio = minf(ratio, (water.position.y - start.y) / (end.y - start.y))
			if end.y > water.end.y:
				ratio = minf(ratio, (water.end.y - start.y) / (end.y - start.y))
			end = start.lerp(end, clampf(ratio, 0, 1))
			impact = true
		if impact or float(shot.life) <= 0:
			# 张网朝向取自这发炮弹的弹道，读档后也使用同一方向。
			shot.net["angle"] = direction.angle()
			resolve.call(end, shot.net)
		else:
			shot.position = [end.x, end.y]
			remaining.append(shot)
	shots = remaining
	queue_redraw()

func _draw() -> void:
	for shot: Dictionary in shots:
		var p: Vector2 = Vector2(shot.position[0], shot.position[1])
		var direction: Vector2 = Vector2(shot.direction[0], shot.direction[1])
		var color: Color = Color.html(shot.net.color)
		draw_set_transform(p, direction.angle())
		draw_line(Vector2(-32, -5), Vector2(-8, -3), Color(0.64, 0.89, 0.89, 0.28), 1.4, true)
		draw_line(Vector2(-25, 6), Vector2(-8, 3), Color(0.64, 0.89, 0.89, 0.20), 1.4, true)
		draw_line(Vector2(-8, 0), Vector2(4, 0), color.darkened(0.48), 10, true)
		draw_circle(Vector2(4, 0), 5, Color("b19161"), true, -1.0, true)
		draw_arc(Vector2(4, 0), 4, -1.5, 0.3, 8, Color("f2dfaf"), 1.4, true)
		for x: int in [-7, -3, 1]:
			draw_line(Vector2(x - 1, 4), Vector2(x + 1, -4), color.lightened(0.32), 1.6, true)
		draw_set_transform(Vector2.ZERO)
