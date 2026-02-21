/**
 * Matter.js 物理エンジンのセットアップ
 */
import Matter from 'matter-js'
import decomp from 'poly-decomp'

const { Engine, Runner, Bodies, Body, World } = Matter

Matter.Common.setDecomp(decomp)

export function createPhysicsEngine(width, height) {
  const engine = Engine.create({
    gravity: { x: 0, y: 3.0 }   // 速めの落下
  })

  const world = engine.world

  const islandWidth = width * 0.45
  const islandX = width / 2
  const islandY = height - 55

  const island = Bodies.rectangle(islandX, islandY, islandWidth, 20, {
    isStatic: true,
    label: 'island',
    friction: 1.0,
    restitution: 0.0
  })

  const leftWall = Bodies.rectangle(-10, height / 2, 20, height * 2, {
    isStatic: true,
    label: 'wall-left',
    friction: 0.5,
    restitution: 0.0
  })

  const rightWall = Bodies.rectangle(width + 10, height / 2, 20, height * 2, {
    isStatic: true,
    label: 'wall-right',
    friction: 0.5,
    restitution: 0.0
  })

  World.add(world, [island, leftWall, rightWall])

  const runner = Runner.create()
  Runner.run(runner, engine)

  return { engine, world, runner, island, width, height, islandY }
}

const BODY_OPTIONS = {
  restitution: 0.0,
  friction: 0.9,
  frictionAir: 0.02,
  density: 0.004,
  label: 'kanji'
}

export function addKanjiBody(physics, x, size, vertices = null) {
  const { world } = physics
  let body

  if (vertices && vertices.length >= 3) {
    try {
      body = Bodies.fromVertices(x, -size, vertices, BODY_OPTIONS, true)
      Body.setPosition(body, { x, y: -size })
    } catch (e) {
      body = null
    }
  }

  if (!body) {
    body = Bodies.rectangle(x, -size, size * 0.82, size * 0.82, BODY_OPTIONS)
  }

  World.add(world, body)
  return body
}

export function removeBody(physics, body) {
  World.remove(physics.world, body)
}

export function checkFallen(physics, body) {
  return body.position.y > physics.height + 150
}
