class_name CaptureResolver
extends RefCounted

func covered(fish: FishActor, center: Vector2, radius: float, stretch: Vector2 = Vector2.ONE, angle: float = 0.0) -> bool:
	if not fish.can_capture():
		return false
	var reach: float = radius * stretch.x + fish.collision_radius
	if center.distance_squared_to(fish.global_position) > reach * reach:
		return false
	var polygon: PackedVector2Array = fish.collision_polygon()
	if stretch != Vector2.ONE:
		# 将鱼体映射到团网坐标后逐边求交，鱼头或鱼尾进入长网也能判定。
		var net_transform := Transform2D(angle, stretch, 0.0, center)
		polygon = net_transform.affine_inverse() * polygon
		center = Vector2.ZERO
	if Geometry2D.is_point_in_polygon(center, polygon):
		return true
	for index: int in range(polygon.size()):
		var nearest: Vector2 = Geometry2D.get_closest_point_to_segment(center, polygon[index], polygon[(index + 1) % polygon.size()])
		if nearest.distance_squared_to(center) <= radius * radius:
			return true
	return false

func succeeds(fish: FishActor, net: Dictionary, rng: RandomNumberGenerator) -> bool:
	if fish.definition.reward_mode == "bonus_direct":
		return true
	return rng.randf() < clampf(fish.definition.p_base * float(net.probability_factor), 0, 0.95)
