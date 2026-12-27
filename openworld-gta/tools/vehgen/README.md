# Vehicle generator

Models every vehicle in code and writes `client/public/vehicles/vehicles.{json,bin}`. Needs `meshoptimizer` (npm).

    node build.mjs <type>      # one type into ./out (types.mjs, moto.mjs, heavy.mjs, air.mjs)
    node pack.mjs ../../client/public/vehicles sedan suv sports truck monster bikeSport bikeCruiser bikeClassic plane heli

Always list every type when packing. The game reads the result in `client/src/engine/VehicleBatch.js`.
