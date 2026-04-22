CREATE TABLE IF NOT EXISTS productos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(255) NOT NULL,
    categoria VARCHAR(100) DEFAULT 'General',
    precio DECIMAL(10, 2) NOT NULL,
    stock INT DEFAULT 0,
    fecha_creacion DATETIME DEFAULT CURRENT_TIMESTAMP,
    fecha_actualizacion DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS trabajadores (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(255) NOT NULL,
    usuario VARCHAR(100) UNIQUE,
    password VARCHAR(255),
    rol VARCHAR(50) DEFAULT 'trabajador',
    telefono VARCHAR(50),
    activo TINYINT DEFAULT 1,
    fecha_creacion DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ventas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trabajador_id INT NOT NULL,
    total DECIMAL(10, 2) NOT NULL,
    fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS detalle_ventas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    venta_id INT NOT NULL,
    producto_id INT NOT NULL,
    cantidad INT NOT NULL,
    precio_unitario DECIMAL(10, 2) NOT NULL,
    subtotal DECIMAL(10, 2) NOT NULL,
    FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE CASCADE,
    FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inventario_trabajador (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trabajador_id INT NOT NULL,
    producto_id INT NOT NULL,
    stock INT DEFAULT 0,
    fecha_actualizacion DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE(trabajador_id, producto_id),
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) ON DELETE CASCADE,
    FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS entregas_inventario (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trabajador_id INT NOT NULL,
    fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS detalle_entregas_inventario (
    id INT AUTO_INCREMENT PRIMARY KEY,
    entrega_id INT NOT NULL,
    producto_id INT NOT NULL,
    cantidad INT NOT NULL,
    FOREIGN KEY (entrega_id) REFERENCES entregas_inventario(id) ON DELETE CASCADE,
    FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE
);

-- Insertar usuarios de ejemplo con contraseña temporal (cambiar al desplegar)
-- Password temporal: cambia_esta_clave_2026
INSERT IGNORE INTO trabajadores (nombre, usuario, password, rol, telefono, activo) VALUES 
('Administrador', 'admin', '$2y$10$iF7CWC2fKHtyCprq.kWOKOmPmt135sQVa/4ab95unKilFGncZkga.', 'admin', '', 1),
('Garifa', 'garifa', '$2y$10$iF7CWC2fKHtyCprq.kWOKOmPmt135sQVa/4ab95unKilFGncZkga.', 'trabajador', '', 1),
('Fabiola', 'fabiola', '$2y$10$iF7CWC2fKHtyCprq.kWOKOmPmt135sQVa/4ab95unKilFGncZkga.', 'trabajador', '', 1),
('Brenda', 'brenda', '$2y$10$iF7CWC2fKHtyCprq.kWOKOmPmt135sQVa/4ab95unKilFGncZkga.', 'trabajador', '', 1);

-- Insertar productos base
INSERT INTO productos (nombre, categoria, precio, stock) VALUES
('Obleas', 'Obleas', 30.00, 50),
('Semillas Cristalizadas', 'Semillas', 30.00, 30),
('Semillas Horneadas', 'Semillas', 30.00, 30),
('Ciruelas con Nuez', 'Frutos Secos', 30.00, 25),
('Galletas de Amaranto', 'Galletas', 30.00, 40),
('Doraditas de Nata', 'Galletas', 30.00, 35),
('Verdura Deshidratada', 'Verduras', 30.00, 20),
('Gomitas de Guayaba', 'Gomitas', 20.00, 50),
('Gomitas de Maracuyá', 'Gomitas', 20.00, 50),
('Gomitas de Lichi', 'Gomitas', 20.00, 45),
('Gomitas de Guanábana', 'Gomitas', 20.00, 45),
('Gomitas de Mango', 'Gomitas', 20.00, 50),
('Bombón con Nuez', 'Dulces', 20.00, 40),
('Pasas con Chocolate', 'Dulces', 20.00, 35),
('Huesitos de Chocolate', 'Dulces', 20.00, 40),
('Alegrías de Miel', 'Alegrías', 20.00, 45),
('Alegrías de Chocolate', 'Alegrías', 20.00, 45),
('Alegrías Choco Menta', 'Alegrías', 20.00, 40),
('Choco Hojuela', 'Botanas', 20.00, 35),
('Enjambres', 'Botanas', 20.00, 30),
('Muéganos', 'Botanas', 20.00, 30),
('Churros de Sal', 'Churros', 20.00, 40),
('Churros de Chipotle', 'Churros', 20.00, 40),
('Churros de Tajín', 'Churros', 20.00, 40),
('Hot Nuts', 'Cacahuates', 20.00, 50),
('Cacahuates Queso', 'Cacahuates', 20.00, 50),
('Cacahuates Español con Ajo', 'Cacahuates', 20.00, 45),
('Abas', 'Cacahuates', 20.00, 40),
('Botanero', 'Cacahuates', 20.00, 50),
('Papatinas', 'Cacahuates', 20.00, 45);
