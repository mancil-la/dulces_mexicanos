<?php
// api/index.php
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization");
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit;
}

// Configuración de base de datos
$db_host = getenv('DB_HOST') ?: 'localhost';
$db_name = getenv('DB_NAME') ?: 'CHANGE_ME_DB_NAME';
$db_user = getenv('DB_USER') ?: 'CHANGE_ME_DB_USER';
$db_pass = getenv('DB_PASS') ?: 'CHANGE_ME_DB_PASS';

try {
    $pdo = new PDO("mysql:host=$db_host;dbname=$db_name;charset=utf8", $db_user, $db_pass);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
    $pdo->setAttribute(PDO::ATTR_STRINGIFY_FETCHES, false);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(["error" => "Error de conexión a la base de datos", "details" => $e->getMessage()]);
    exit;
}

// Obtener datos enviados en el cuerpo (JSON)
$input_json = json_decode(file_get_contents('php://input'), true);

$request = isset($_GET['request']) ? rtrim($_GET['request'], '/') : '';
$method = $_SERVER['REQUEST_METHOD'];

// Parse URL a array
$req_parts = explode('/', $request);
$endpoint = $req_parts[0] ?? '';

// Variables globales para respuestas
$response = null;

// Helper: Extraer token y verificar (Token muy básico para el ejemplo)
function getBearerToken() {
    $headers = apache_request_headers();
    if (isset($headers['Authorization'])) {
        if (preg_match('/Bearer\s(\S+)/', $headers['Authorization'], $matches)) {
            return $matches[1];
        }
    }
    return null;
}

// Muy básico sistema de autenticación: El token es el ID de usuario_rol en base64
function verifyUser($pdo) {
    $token = getBearerToken();
    if (!$token) {
        http_response_code(401);
        echo json_encode(['error' => 'No autorizado']);
        exit;
    }
    
    $decoded = base64_decode($token);
    @list($user_id, $role) = explode('_', $decoded);
    
    if (!$user_id) {
        http_response_code(401);
        echo json_encode(['error' => 'Token inválido']);
        exit;
    }
    
    return ['id' => $user_id, 'rol' => $role];
}


// --- ENRUTADOR PRINCIPAL ---

switch ($endpoint) {
    case 'auth':
        $action = $req_parts[1] ?? '';
        if ($method === 'POST' && $action === 'login') {
            $usuario = $input_json['usuario'] ?? '';
            $password = $input_json['password'] ?? '';
            
            $stmt = $pdo->prepare("SELECT * FROM trabajadores WHERE usuario = ? AND activo = 1");
            $stmt->execute([$usuario]);
            $user = $stmt->fetch(PDO::FETCH_ASSOC);
            
            // Validar solo contra el hash almacenado
            if ($user && password_verify($password, $user['password'])) {
                // Token básico con usuario id y rol codificado (No seguro para prod real, pero es simple para HostGator sin librerías JWT)
                $token = base64_encode($user['id'] . '_' . $user['rol']);
                
                unset($user['password']); // No enviar la contraseña al cliente
                echo json_encode(['token' => $token, 'user' => $user]);
            } else {
                http_response_code(401);
                echo json_encode(['error' => 'Credenciales inválidas']);
            }
        } elseif ($method === 'GET' && $action === 'me') {
            $currentUser = verifyUser($pdo);
            $stmt = $pdo->prepare("SELECT id, nombre, usuario, rol, telefono, activo, fecha_creacion FROM trabajadores WHERE id = ?");
            $stmt->execute([$currentUser['id']]);
            $user = $stmt->fetch(PDO::FETCH_ASSOC);
            
            if ($user) {
                echo json_encode($user);
            } else {
                http_response_code(401);
                echo json_encode(['error' => 'Usuario no encontrado']);
            }
        } elseif ($method === 'POST' && $action === 'logout') {
            echo json_encode(['success' => true]);
        }
        break;

    case 'reportes':
        $currentUser = verifyUser($pdo);
        $action = $req_parts[1] ?? '';
        
        if ($method === 'GET' && $action === 'resumen') {
            // Dashboard summary
            $res = [];
            
            $stmt = $pdo->query("SELECT COUNT(*) as total FROM productos");
            $res['total_productos'] = $stmt->fetchColumn();
            
            $stmt = $pdo->query("SELECT COUNT(*) as total FROM trabajadores WHERE activo = 1");
            $res['trabajadores_activos'] = $stmt->fetchColumn();
            
            if ($currentUser['rol'] === 'admin') {
                $stmt = $pdo->query("SELECT COUNT(*) as total, COALESCE(SUM(total), 0) as suma FROM ventas WHERE DATE(fecha) = CURDATE()");
            } else {
                $stmt = $pdo->prepare("SELECT COUNT(*) as total, COALESCE(SUM(total), 0) as suma FROM ventas WHERE DATE(fecha) = CURDATE() AND trabajador_id = ?");
                $stmt->execute([$currentUser['id']]);
            }
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            $res['ventas_hoy'] = $row['total'];
            $res['total_hoy'] = (float)$row['suma'];
            
            if ($currentUser['rol'] === 'admin') {
                $stmt = $pdo->query("SELECT COUNT(*) as total, COALESCE(SUM(total), 0) as suma FROM ventas");
            } else {
                $stmt = $pdo->prepare("SELECT COUNT(*) as total, COALESCE(SUM(total), 0) as suma FROM ventas WHERE trabajador_id = ?");
                $stmt->execute([$currentUser['id']]);
            }
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            $res['ventas_totales'] = $row['total'];
            $res['total_general'] = (float)$row['suma'];
            
            echo json_encode($res);
        } elseif ($method === 'GET' && $action === 'ventas-por-trabajador') {
            if ($currentUser['rol'] !== 'admin') {
                http_response_code(403); echo json_encode(['error' => 'Acceso denegado']); exit;
            }
            
            $inicio = $_GET['fecha_inicio'] ?? date('Y-m-d', strtotime('-7 days'));
            $fin = $_GET['fecha_fin'] ?? date('Y-m-d');
            
            $stmt = $pdo->prepare("SELECT t.id, t.nombre, COUNT(v.id) as total_ventas, COALESCE(SUM(v.total), 0) as total_vendido 
            FROM trabajadores t LEFT JOIN ventas v ON t.id = v.trabajador_id AND DATE(v.fecha) >= ? AND DATE(v.fecha) <= ? 
            GROUP BY t.id, t.nombre ORDER BY total_vendido DESC");
            $stmt->execute([$inicio, $fin]);
            echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
        } elseif ($method === 'GET' && $action === 'productos-mas-vendidos') {
            $stmt = $pdo->query("SELECT p.id, p.nombre, p.categoria, SUM(dv.cantidad) as cantidad_vendida, SUM(dv.subtotal) as total_vendido 
            FROM productos p JOIN detalle_ventas dv ON p.id = dv.producto_id GROUP BY p.id, p.nombre, p.categoria ORDER BY cantidad_vendida DESC LIMIT 10");
            echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
        }
        break;

    case 'productos':
        $currentUser = verifyUser($pdo);
        $id = $req_parts[1] ?? null;
        $subaction = $req_parts[2] ?? null;

        if ($method === 'GET') {
            $stmt = $pdo->query("SELECT * FROM productos ORDER BY nombre");
            echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
        } elseif ($method === 'POST' && !$id) {
            if ($currentUser['rol'] !== 'admin') { http_response_code(403); exit; }
            $nombre = $input_json['nombre'];
            $categoria = $input_json['categoria'] ?? 'General';
            $precio = $input_json['precio'];
            $stock = $input_json['stock'] ?? 0;
            
            $stmt = $pdo->prepare("INSERT INTO productos (nombre, categoria, precio, stock) VALUES (?, ?, ?, ?)");
            $stmt->execute([$nombre, $categoria, $precio, $stock]);
            echo json_encode(['id' => $pdo->lastInsertId(), 'success' => true]);
            
        } elseif ($method === 'PUT' && $id) {
            if ($currentUser['rol'] !== 'admin') { http_response_code(403); exit; }
            $nombre = $input_json['nombre'];
            $categoria = $input_json['categoria'];
            $precio = $input_json['precio'];
            $stock = $input_json['stock'];
            
            $stmt = $pdo->prepare("UPDATE productos SET nombre = ?, categoria = ?, precio = ?, stock = ? WHERE id = ?");
            $stmt->execute([$nombre, $categoria, $precio, $stock, $id]);
            echo json_encode(['success' => true]);
            
        } elseif ($method === 'DELETE' && $id) {
            if ($currentUser['rol'] !== 'admin') { http_response_code(403); exit; }
            $stmt = $pdo->prepare("DELETE FROM productos WHERE id = ?");
            $stmt->execute([$id]);
            echo json_encode(['success' => true]);
            
        } elseif ($method === 'POST' && $subaction === 'ajustar-stock') {
            if ($currentUser['rol'] !== 'admin') { http_response_code(403); exit; }
            $delta = (int)($input_json['delta']);
            
            $stmt = $pdo->prepare("UPDATE productos SET stock = stock + (?) WHERE id = ? AND (stock + (?)) >= 0");
            $stmt->execute([$delta, $id, $delta]);
            
            if ($stmt->rowCount() > 0) {
                echo json_encode(['success' => true]);
            } else {
                http_response_code(400); echo json_encode(['error' => 'Stock insuficiente']);
            }
        }
        break;

    case 'trabajadores':
        $currentUser = verifyUser($pdo);
        if ($currentUser['rol'] !== 'admin') { http_response_code(403); echo json_encode(['error' => 'Acceso denegado']); exit; }
        
        $id = $req_parts[1] ?? null;
        
        if ($method === 'GET') {
            $stmt = $pdo->query("SELECT id, nombre, usuario, rol, telefono, activo, fecha_creacion FROM trabajadores ORDER BY nombre");
            echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
        } elseif ($method === 'POST' && !$id) {
            $nombre = $input_json['nombre'];
            $usuario = $input_json['usuario'];
            $password = password_hash($input_json['password'], PASSWORD_BCRYPT);
            $rol = $input_json['rol'] ?? 'trabajador';
            $telefono = $input_json['telefono'] ?? '';
            $activo = $input_json['activo'] ?? 1;
            
            $stmt = $pdo->prepare("INSERT INTO trabajadores (nombre, usuario, password, rol, telefono, activo) VALUES (?, ?, ?, ?, ?, ?)");
            $stmt->execute([$nombre, $usuario, $password, $rol, $telefono, $activo]);
            echo json_encode(['id' => $pdo->lastInsertId(), 'success' => true]);
            
        } elseif ($method === 'PUT' && $id) {
            $nombre = $input_json['nombre'];
            $usuario = $input_json['usuario'];
            $rol = $input_json['rol'];
            $telefono = $input_json['telefono'];
            $activo = $input_json['activo'];
            
            if (!empty($input_json['password'])) {
                $password = password_hash($input_json['password'], PASSWORD_BCRYPT);
                $stmt = $pdo->prepare("UPDATE trabajadores SET nombre = ?, usuario = ?, password = ?, rol = ?, telefono = ?, activo = ? WHERE id = ?");
                $stmt->execute([$nombre, $usuario, $password, $rol, $telefono, $activo, $id]);
            } else {
                $stmt = $pdo->prepare("UPDATE trabajadores SET nombre = ?, usuario = ?, rol = ?, telefono = ?, activo = ? WHERE id = ?");
                $stmt->execute([$nombre, $usuario, $rol, $telefono, $activo, $id]);
            }
            echo json_encode(['success' => true]);
        }
        break;

    case 'ventas':
        $currentUser = verifyUser($pdo);
        $id = $req_parts[1] ?? null;
        
        if ($method === 'GET') {
            if ($id) {
                // Detalle de una venta para ticket
                $sql = "SELECT v.*, t.nombre as trabajador_nombre FROM ventas v JOIN trabajadores t ON v.trabajador_id = t.id WHERE v.id = ?";
                $params = [$id];

                // Un trabajador solo puede ver sus propias ventas
                if ($currentUser['rol'] !== 'admin') {
                    $sql .= " AND v.trabajador_id = ?";
                    $params[] = $currentUser['id'];
                }

                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);
                $venta = $stmt->fetch(PDO::FETCH_ASSOC);

                if (!$venta) {
                    http_response_code(404);
                    echo json_encode(['error' => 'Venta no encontrada']);
                    break;
                }

                $stmtDet = $pdo->prepare("SELECT dv.*, p.nombre as producto_nombre FROM detalle_ventas dv JOIN productos p ON dv.producto_id = p.id WHERE dv.venta_id = ? ORDER BY dv.id ASC");
                $stmtDet->execute([$id]);
                $detalles = $stmtDet->fetchAll(PDO::FETCH_ASSOC);

                // Asegurar numéricos consistentes para frontend (ticket)
                $venta['total'] = (float)$venta['total'];
                foreach ($detalles as &$d) {
                    $d['cantidad'] = (int)$d['cantidad'];
                    $d['precio_unitario'] = (float)$d['precio_unitario'];
                    $d['subtotal'] = (float)$d['subtotal'];
                }
                unset($d);

                $venta['detalles'] = $detalles;
                echo json_encode($venta);
            } else {
                // Historial de ventas
                $trabajador_id = $_GET['trabajador_id'] ?? null;
                $inicio = $_GET['fecha_inicio'] ?? null;
                $fin = $_GET['fecha_fin'] ?? null;

                $sql = "SELECT v.*, t.nombre as trabajador_nombre FROM ventas v JOIN trabajadores t ON v.trabajador_id = t.id WHERE 1=1";
                $params = [];

                if ($trabajador_id) { $sql .= " AND v.trabajador_id = ?"; $params[] = $trabajador_id; }
                if ($inicio) { $sql .= " AND DATE(v.fecha) >= ?"; $params[] = $inicio; }
                if ($fin) { $sql .= " AND DATE(v.fecha) <= ?"; $params[] = $fin; }

                // Si no es admin, siempre limitar al propio usuario
                if ($currentUser['rol'] !== 'admin') {
                    $sql .= " AND v.trabajador_id = ?";
                    $params[] = $currentUser['id'];
                }

                $sql .= " ORDER BY v.fecha DESC";

                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);
                $ventas = $stmt->fetchAll(PDO::FETCH_ASSOC);

                foreach ($ventas as &$v) {
                    $v['total'] = (float)$v['total'];
                }
                unset($v);

                echo json_encode($ventas);
            }
        } elseif ($method === 'POST') {
            $trabajador_id = $input_json['trabajador_id'];
            $productos = $input_json['productos'];
            
            // Total
            $total = 0;
            foreach ($productos as $p) { $total += $p['precio'] * $p['cantidad']; }
            
            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare("INSERT INTO ventas (trabajador_id, total) VALUES (?, ?)");
                $stmt->execute([$trabajador_id, $total]);
                $venta_id = $pdo->lastInsertId();
                
                // Fetch user role
                $uStmt = $pdo->prepare("SELECT rol FROM trabajadores WHERE id = ?");
                $uStmt->execute([$trabajador_id]);
                $workerRole = $uStmt->fetchColumn();
                $isAdmin = ($workerRole === 'admin');
                
                foreach ($productos as $p) {
                    $subtotal = $p['precio'] * $p['cantidad'];
                    $stmt2 = $pdo->prepare("INSERT INTO detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, subtotal) VALUES (?, ?, ?, ?, ?)");
                    $stmt2->execute([$venta_id, $p['id'], $p['cantidad'], $p['precio'], $subtotal]);
                    
                    if ($isAdmin) {
                        $stmt3 = $pdo->prepare("UPDATE productos SET stock = stock - ? WHERE id = ?");
                        $stmt3->execute([$p['cantidad'], $p['id']]);
                    } else {
                        $stmt3 = $pdo->prepare("UPDATE inventario_trabajador SET stock = stock - ? WHERE trabajador_id = ? AND producto_id = ?");
                        $stmt3->execute([$p['cantidad'], $trabajador_id, $p['id']]);
                    }
                }
                
                $pdo->commit();
                echo json_encode(['id' => $venta_id, 'total' => $total, 'success' => true]);
            } catch (Exception $e) {
                $pdo->rollBack();
                http_response_code(500);
                echo json_encode(['error' => 'Error al registrar venta', 'details' => $e->getMessage()]);
            }
        } elseif ($method === 'DELETE' && $id) {
            // Solo admin puede borrar ventas
            if ($currentUser['rol'] !== 'admin') {
                http_response_code(403);
                echo json_encode(['error' => 'Solo el administrador puede eliminar ventas']);
                exit;
            }
            
            $pdo->beginTransaction();
            try {
                // Obtener la venta y su trabajador
                $stmtV = $pdo->prepare("SELECT * FROM ventas WHERE id = ?");
                $stmtV->execute([$id]);
                $venta = $stmtV->fetch(PDO::FETCH_ASSOC);
                
                if (!$venta) {
                    $pdo->rollBack();
                    http_response_code(404);
                    echo json_encode(['error' => 'Venta no encontrada']);
                    exit;
                }
                
                // Obtener rol del trabajador de la venta
                $uStmt = $pdo->prepare("SELECT rol FROM trabajadores WHERE id = ?");
                $uStmt->execute([$venta['trabajador_id']]);
                $workerRole = $uStmt->fetchColumn();
                $wasAdmin = ($workerRole === 'admin');
                
                // Restaurar stock de los detalles
                $stmtDet = $pdo->prepare("SELECT * FROM detalle_ventas WHERE venta_id = ?");
                $stmtDet->execute([$id]);
                $detalles = $stmtDet->fetchAll(PDO::FETCH_ASSOC);
                
                foreach ($detalles as $d) {
                    if ($wasAdmin) {
                        $stmt3 = $pdo->prepare("UPDATE productos SET stock = stock + ? WHERE id = ?");
                        $stmt3->execute([$d['cantidad'], $d['producto_id']]);
                    } else {
                        $stmt3 = $pdo->prepare("UPDATE inventario_trabajador SET stock = stock + ? WHERE trabajador_id = ? AND producto_id = ?");
                        $stmt3->execute([$d['cantidad'], $venta['trabajador_id'], $d['producto_id']]);
                    }
                }
                
                // Eliminar detalles y venta
                $pdo->prepare("DELETE FROM detalle_ventas WHERE venta_id = ?")->execute([$id]);
                $pdo->prepare("DELETE FROM ventas WHERE id = ?")->execute([$id]);
                
                $pdo->commit();
                echo json_encode(['success' => true]);
            } catch (Exception $e) {
                $pdo->rollBack();
                http_response_code(500);
                echo json_encode(['error' => 'Error al eliminar venta', 'details' => $e->getMessage()]);
            }
        } elseif ($method === 'PUT' && $id) {
            // Solo admin puede modificar ventas
            if ($currentUser['rol'] !== 'admin') {
                http_response_code(403);
                echo json_encode(['error' => 'Solo el administrador puede modificar ventas']);
                exit;
            }
            
            $productosNuevos = $input_json['productos'];
            
            $pdo->beginTransaction();
            try {
                // Obtener la venta actual
                $stmtV = $pdo->prepare("SELECT * FROM ventas WHERE id = ?");
                $stmtV->execute([$id]);
                $venta = $stmtV->fetch(PDO::FETCH_ASSOC);
                
                if (!$venta) {
                    $pdo->rollBack();
                    http_response_code(404);
                    echo json_encode(['error' => 'Venta no encontrada']);
                    exit;
                }
                
                // Obtener rol del trabajador
                $uStmt = $pdo->prepare("SELECT rol FROM trabajadores WHERE id = ?");
                $uStmt->execute([$venta['trabajador_id']]);
                $workerRole = $uStmt->fetchColumn();
                $wasAdmin = ($workerRole === 'admin');
                
                // 1. Restaurar stock viejo
                $stmtDet = $pdo->prepare("SELECT * FROM detalle_ventas WHERE venta_id = ?");
                $stmtDet->execute([$id]);
                $detallesViejos = $stmtDet->fetchAll(PDO::FETCH_ASSOC);
                
                foreach ($detallesViejos as $d) {
                    if ($wasAdmin) {
                        $pdo->prepare("UPDATE productos SET stock = stock + ? WHERE id = ?")->execute([$d['cantidad'], $d['producto_id']]);
                    } else {
                        $pdo->prepare("UPDATE inventario_trabajador SET stock = stock + ? WHERE trabajador_id = ? AND producto_id = ?")->execute([$d['cantidad'], $venta['trabajador_id'], $d['producto_id']]);
                    }
                }
                
                // 2. Eliminar detalles viejos
                $pdo->prepare("DELETE FROM detalle_ventas WHERE venta_id = ?")->execute([$id]);
                
                // 3. Insertar nuevos detalles y descontar stock
                $nuevoTotal = 0;
                foreach ($productosNuevos as $p) {
                    $subtotal = $p['precio'] * $p['cantidad'];
                    $nuevoTotal += $subtotal;
                    
                    $pdo->prepare("INSERT INTO detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, subtotal) VALUES (?, ?, ?, ?, ?)")
                        ->execute([$id, $p['id'], $p['cantidad'], $p['precio'], $subtotal]);
                    
                    if ($wasAdmin) {
                        $pdo->prepare("UPDATE productos SET stock = stock - ? WHERE id = ?")->execute([$p['cantidad'], $p['id']]);
                    } else {
                        $pdo->prepare("UPDATE inventario_trabajador SET stock = stock - ? WHERE trabajador_id = ? AND producto_id = ?")->execute([$p['cantidad'], $venta['trabajador_id'], $p['id']]);
                    }
                }
                
                // 4. Actualizar total de la venta
                $pdo->prepare("UPDATE ventas SET total = ? WHERE id = ?")->execute([$nuevoTotal, $id]);
                
                $pdo->commit();
                echo json_encode(['success' => true, 'total' => $nuevoTotal]);
            } catch (Exception $e) {
                $pdo->rollBack();
                http_response_code(500);
                echo json_encode(['error' => 'Error al modificar venta', 'details' => $e->getMessage()]);
            }
        }
        break;

    case 'inventario':
        $currentUser = verifyUser($pdo);
        $id = $req_parts[1] ?? null; // ID del trabajador
        $action = $req_parts[2] ?? null;

        if ($method === 'GET' && $id) {
            if ($action === 'historial') {
                $stmt = $pdo->prepare("SELECT e.id, e.fecha, COUNT(d.id) as total_items FROM entregas_inventario e JOIN detalle_entregas_inventario d ON e.id = d.entrega_id WHERE e.trabajador_id = ? GROUP BY e.id ORDER BY e.fecha DESC LIMIT 10");
                $stmt->execute([$id]);
                echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
            } elseif ($action === 'detalles' && isset($req_parts[3])) {
                $entregaId = $req_parts[3];
                $stmt = $pdo->prepare("SELECT d.*, p.nombre, p.categoria FROM detalle_entregas_inventario d JOIN productos p ON d.producto_id = p.id WHERE d.entrega_id = ?");
                $stmt->execute([$entregaId]);
                echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
            } else {
                $stmt = $pdo->prepare("SELECT i.*, p.nombre, p.categoria, p.precio, p.stock as stock_global FROM inventario_trabajador i JOIN productos p ON i.producto_id = p.id WHERE i.trabajador_id = ?");
                $stmt->execute([$id]);
                echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
            }
        } elseif ($method === 'POST' && $id === 'asignar-masivo') {
            if ($currentUser['rol'] !== 'admin') { http_response_code(403); exit; }
            $trabajadorId = $input_json['trabajador_id'];
            $asignaciones = $input_json['asignaciones'];
            
            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare("INSERT INTO entregas_inventario (trabajador_id) VALUES (?)");
                $stmt->execute([$trabajadorId]);
                $entregaId = $pdo->lastInsertId();
                
                foreach ($asignaciones as $asig) {
                    $prod_id = $asig['producto_id'];
                    $qty = (int)$asig['cantidad'];
                    
                    // descontar global
                    $stmt1 = $pdo->prepare("UPDATE productos SET stock = stock - ? WHERE id = ? AND stock >= ?");
                    $stmt1->execute([$qty, $prod_id, $qty]);
                    if ($stmt1->rowCount() == 0) { throw new Exception("Stock global insuficiente"); }
                    
                    // agregar a trabajador
                    $stmt2 = $pdo->prepare("INSERT INTO inventario_trabajador (trabajador_id, producto_id, stock) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE stock = stock + ?");
                    $stmt2->execute([$trabajadorId, $prod_id, $qty, $qty]);
                    
                    // registrar entrega
                    $stmt3 = $pdo->prepare("INSERT INTO detalle_entregas_inventario (entrega_id, producto_id, cantidad) VALUES (?, ?, ?)");
                    $stmt3->execute([$entregaId, $prod_id, $qty]);
                }
                
                $pdo->commit();
                echo json_encode(['success' => true, 'id' => $entregaId]);
            } catch (Exception $e) {
                $pdo->rollBack();
                http_response_code(500);
                echo json_encode(['error' => 'Error al asignar', 'details' => $e->getMessage()]);
            }
        }
        break;

    default:
        http_response_code(404);
        echo json_encode(['error' => 'Endpoint no encontrado']);
        break;
}
