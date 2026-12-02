-- Building and wing names are unique per parent ignoring capitalisation, like societies and flats ("Tower 1" and "tower 1" are the same name).
CREATE UNIQUE INDEX buildings_name_ci ON buildings (society_id, lower(name));
CREATE UNIQUE INDEX wings_name_ci ON wings (building_id, lower(name));
